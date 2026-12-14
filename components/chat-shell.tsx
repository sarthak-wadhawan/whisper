"use client";

import Pusher from "pusher-js";
import { signOut } from "next-auth/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { themes, type Conversation, type DirectoryPerson, type Person, type ProfileDetails, type RealtimeConfig, type Theme, type Timeline, type Viewer } from "@/lib/types";
import { isId } from "@/lib/validation";
import { api as serverApi, previewTime, useResource, type RequestData } from "./data";
import { createDemoRequest } from "./demo-data";
import { Composer, TimelineView, type ComposerTarget, type Outgoing } from "./messages";
import { Avatar, Glyph, IconButton, Modal, Search } from "./ui";

type InboxPage = { items: Conversation[]; next: number | null };
type DialogName = "contact" | "group" | "profile" | "delete" | null;

function useLive(viewerId: string, realtime: RealtimeConfig | null, demo: boolean) {
  const [revision, setRevision] = useState(0);
  const broadcast = useRef<BroadcastChannel | null>(null);
  const queued = useRef<ReturnType<typeof setTimeout> | null>(null);
  const invalidate = useCallback(() => {
    if (queued.current) return;
    queued.current = setTimeout(() => {
      queued.current = null;
      setRevision(value => value + 1);
    }, 85);
  }, []);

  useEffect(() => {
    if (demo || typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("whisper-inbox");
    broadcast.current = channel;
    channel.onmessage = invalidate;
    return () => { channel.close(); broadcast.current = null; };
  }, [demo, invalidate]);

  useEffect(() => {
    if (demo) {
      function resetRestoredPage(event: PageTransitionEvent) {
        if (event.persisted) window.location.reload();
      }
      window.addEventListener("pageshow", resetRestoredPage);
      return () => {
        window.removeEventListener("pageshow", resetRestoredPage);
        if (queued.current) { clearTimeout(queued.current); queued.current = null; }
      };
    }
    const pusher = realtime ? new Pusher(realtime.key, {
      cluster: realtime.cluster,
      channelAuthorization: { endpoint: "/api/realtime", transport: "ajax" },
    }) : null;
    const channelName = "private-user-" + viewerId;
    const channel = pusher?.subscribe(channelName);
    channel?.bind("conversation-change", invalidate);
    channel?.bind("pusher:subscription_succeeded", invalidate);
    let lastPoll = Date.now();
    const polling = setInterval(() => {
      const live = channel?.subscribed && pusher?.connection.state === "connected";
      if (document.visibilityState === "visible" && Date.now() - lastPoll >= (live ? 36000 : 4000)) {
        lastPoll = Date.now();
        invalidate();
      }
    }, 2000);
    function active() {
      if (document.visibilityState === "visible") void serverApi("/api/active", "POST", {}).catch(() => {});
    }
    function focus() { active(); invalidate(); }
    active();
    const heartbeat = setInterval(active, 45000);
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    return () => {
      clearInterval(polling);
      clearInterval(heartbeat);
      if (queued.current) { clearTimeout(queued.current); queued.current = null; }
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
      pusher?.unsubscribe(channelName);
      pusher?.disconnect();
    };
  }, [demo, invalidate, realtime, viewerId]);

  const changed = useCallback(() => { invalidate(); broadcast.current?.postMessage("changed"); }, [invalidate]);
  return { revision, changed };
}

export function ChatShell({ viewer, realtime, initialChat, initialPeople, demo = false }: {
  viewer: Viewer; realtime: RealtimeConfig | null; initialChat: string | null; initialPeople: boolean; demo?: boolean;
}) {
  const [api] = useState(() => demo ? createDemoRequest() : serverApi);
  const [selected, setSelected] = useState(initialChat);
  const [view, setView] = useState<"chat" | "people">(initialPeople ? "people" : "chat");
  const [chatSearch, setChatSearch] = useState("");
  const [peopleSearch, setPeopleSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [before, setBefore] = useState<string | null>(null);
  const [target, setTarget] = useState<ComposerTarget | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState(false);
  const [dialog, setDialog] = useState<DialogName>(null);
  const [me, setMe] = useState(viewer);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [pending, setPending] = useState(false);
  const { revision, changed } = useLive(viewer.id, realtime, demo);
  const inbox = useResource<InboxPage>(`/api/inbox?q=${encodeURIComponent(chatSearch)}&offset=${offset}`, revision, api);
  const activeChat = view === "chat" ? selected : null;
  const selectedData = useResource<InboxPage>(activeChat ? `/api/inbox?chat=${activeChat}` : null, revision, api);
  const people = useResource<DirectoryPerson[]>(view === "people" ? `/api/people?q=${encodeURIComponent(peopleSearch)}` : null, revision, api);
  const timeline = useResource<Timeline>(activeChat ? `/api/conversations/${activeChat}/messages${before ? "?before=" + before : ""}` : null, revision, api);

  const current = selectedData?.data?.items[0] || inbox?.data?.items.find(item => item.id === activeChat);
  const selectedMissing = selectedData?.data && selectedData.data.items.length === 0;
  const authorizations = current?.members.filter(member => member.id !== viewer.id) || [];
  const seen = timeline?.data?.items.at(-1)?.seq;

  useEffect(() => {
    if (!activeChat || !seen) return;
    async function mark() {
      if (document.visibilityState === "visible" && document.hasFocus()) {
        const receipt = await api<{ changed: boolean }>(`/api/conversations/${activeChat}/read`, "POST", { seq: seen }).catch(() => null);
        if (receipt?.changed) changed();
      }
    }
    void mark();
    window.addEventListener("focus", mark);
    return () => window.removeEventListener("focus", mark);
  }, [activeChat, seen, changed, api]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), notice.error ? 6500 : 2600);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    function restore() {
      const url = new URL(window.location.href);
      const id = url.searchParams.get("chat");
      setSelected(isId(id) ? id : null);
      setView(url.searchParams.get("view") === "people" ? "people" : "chat");
      setBefore(null);
      setTarget(null);
      setDrawer(false);
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);

  function navigate(target: "chat" | "people", id: string | null = null) {
    setSelected(id);
    setView(target);
    setBefore(null);
    setTarget(null);
    setDrawer(false);
    setMenu(false);
    const url = (demo ? "/demo" : "/conversations") + (id ? `?chat=${id}` : target === "people" ? "?view=people" : "");
    if (location.pathname + location.search !== url) history.pushState({}, "", url);
  }

  function toast(text: string, error = false) { setNotice({ text, error }); }
  function pickTarget(next: ComposerTarget) {
    setDrawer(false);
    setTarget(next);
  }

  async function mutation(task: () => Promise<unknown>, success?: string) {
    try {
      await task();
      changed();
      if (success) toast(success);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Something went wrong.", true);
    }
  }

  async function send(body: Outgoing) {
    await api(`/api/conversations/${activeChat}/messages`, "POST", body);
    if (!body.stickerTarget) setBefore(null);
    setTarget(previous => previous?.message.id === (body.replyTo || body.stickerTarget) ? null : previous);
    changed();
  }

  async function startChat(body: { userId: string } | { members: string[]; name: string }) {
    if (pending) return;
    setPending(true);
    await mutation(async () => {
      const result = await api<{ id: string }>("/api/conversations", "POST", body);
      setDialog(null);
      navigate("chat", result.id);
    });
    setPending(false);
  }

  function openAddContact() {
    setMenu(false);
    setDialog("contact");
  }

  const panel = view === "people" ? "people" : activeChat ? "chat" : "home";
  const emptyInbox = !chatSearch && offset === 0 && !inbox?.error && inbox?.data?.items.length === 0;
  return <div className="app" data-view={panel}>
    <nav className="rail" aria-label="Main navigation">
      <button type="button" className="mark" aria-label="Messages" title="Messages"
        aria-current={view === "chat" ? "page" : undefined} onClick={() => navigate("chat")}>
        <Glyph name="mark" size={22} />
      </button>
      <IconButton name="people" label="People" className={view === "people" ? "active" : ""} onClick={() => navigate("people")} />
      <button className="end profile-user" type="button" onClick={() => setDialog("profile")}>
        <Avatar person={me} size={35} /><span>Profile</span>
      </button>
    </nav>
    {view === "people" ? <main className="people"><div className="people-inner">
      <div className="people-head">
        <h1>People</h1>
        <button className="primary" type="button" onClick={openAddContact}>Add by email</button>
      </div>
      <Search label="Search by name or email" value={peopleSearch} change={setPeopleSearch} />
      {people?.data?.map(person => <div className="person" key={person.id}>
        <Avatar person={person} presence size={38} />
        <div className="person-copy"><h3>{person.name}</h3>
          <small>{person.contact && "Contact · "}{person.online ? "Online" : "Offline"}</small>
        </div>
        <button className="secondary" type="button" disabled={pending} aria-label={`Message ${person.name}`}
          onClick={() => void startChat({ userId: person.id })}><Glyph name="mark" size={16} /> Message</button>
      </div>)}
      {!people && <p role="status" className="blank-note">Loading people…</p>}
      {people?.data?.length === 0 && <p className="blank-note">{peopleSearch ? "No matching people" : "Add someone by their Whisper email."}</p>}
      {people?.error && <p role="alert" className="blank-note error-text">{people.error}</p>}
    </div></main> : <>
      <aside className="inbox" aria-label="Inbox">
        <div className="inbox-top"><h1>Messages</h1><IconButton name="new" label="New conversation"
          aria-expanded={menu} onClick={() => setMenu(!menu)} /></div>
        <Search label="Search conversations" value={chatSearch} change={value => { setChatSearch(value); setOffset(0); }} />
        <div className="thread-list">
          {inbox?.data?.items.map(item => {
            const person = item.group ? item : item.members.find(member => member.id !== viewer.id) || item;
            return <button key={item.id} type="button" className={`thread-row ${item.id === selected ? "selected" : ""} ${item.unread ? "unread" : ""}`}
              aria-current={item.id === selected ? "true" : undefined} onClick={() => navigate("chat", item.id)}>
              <Avatar person={person} size={39} group={item.group} presence />
              <span className="row-copy"><span className="row-name">{item.name}</span><span className="row-preview">{item.preview}</span></span>
              <span className="row-meta">{previewTime(item.activity)}{item.unread && <span className="unread-dot" aria-label="Unread" />}</span>
            </button>;
          })}
          {!inbox && Array.from({ length: 5 }, (_, index) => <div className="skrow" key={index} aria-hidden="true">
            <span className="skavatar" /><span className="skbody"><span className="skeleton" /><span className="skeleton" /></span>
          </div>)}
          {emptyInbox && <div className="inbox-empty">
            <p className="muted small">No conversations yet</p>
            <button className="primary" type="button" onClick={openAddContact}>Add by email</button>
            <button className="link" type="button" onClick={() => navigate("people")}>Find people</button>
          </div>}
          {inbox?.data?.items.length === 0 && chatSearch && <p className="blank-note">No matching conversations</p>}
          {inbox?.error && <p className="blank-note error-text" role="alert">{inbox.error}</p>}
          {(offset > 0 || inbox?.data?.next != null) && <div className="history-controls">
            {offset > 0 && <button className="link" onClick={() => setOffset(Math.max(0, offset - 40))}>Previous</button>}
            {inbox?.data?.next != null && <button className="link" onClick={() => setOffset(inbox.data!.next!)}>More</button>}
          </div>}
        </div>
      </aside>

      <main className="chat" data-theme={current?.theme || "grove"}>
        {activeChat && !selectedMissing ? <>
          <header className="chat-head">
            <IconButton name="back" label="Back to messages" className="mobile-only" onClick={() => navigate("chat")} />
            {current && (current.group
              ? <div className="icon-stack">{current.members.slice(0, 3).map(member => <Avatar key={member.id} person={member} size={27} />)}</div>
              : <Avatar person={authorizations[0] || current} size={37} />)}
            <div><h2>{current?.name || "Conversation"}</h2>
              {current && <p className={`status ${!current.group && authorizations[0]?.online ? "live" : ""}`}>
                {current.group ? `${current.members.length} members` : authorizations[0]?.online ? "Online" : "Offline"}
              </p>}
            </div>
            <div className="head-actions">
              <IconButton name="info" label="Conversation details" aria-expanded={drawer}
                onClick={() => setDrawer(!drawer)} />
              <IconButton name="user" label="Profile" className="mobile-only" onClick={() => setDialog("profile")} />
            </div>
          </header>
          <TimelineView key={`timeline-${activeChat}`} value={timeline?.data} error={timeline?.error} userId={viewer.id} group={Boolean(current?.group)}
            before={before} setBefore={setBefore} actions={{
              onReply: message => pickTarget({ mode: "reply", message }),
              onAttach: message => pickTarget({ mode: "sticker", message }),
              onDropSticker: (id, emoji) => void mutation(() => send({
                clientId: crypto.randomUUID(), kind: "emoji-sticker", text: emoji, stickerTarget: id,
              })),
              onReaction: (id, emoji, active) => mutation(() =>
                api(`/api/conversations/${activeChat}/reactions/${id}`, "POST", { emoji, active })),
              onUnsend: id => mutation(() => api(`/api/conversations/${activeChat}/messages/${id}`, "DELETE")),
            }} />
          {current && <Composer key={`composer-${activeChat}`} send={send} target={target} cancelTarget={() => setTarget(null)} />}
        </> : <section className="empty">
          <div className="symbol"><Glyph name="chats" size={23} /></div>
          <h2>{selectedMissing ? "Conversation unavailable" : emptyInbox ? "Start a conversation" : "Select a conversation"}</h2>
          {selectedMissing && <button className="secondary" onClick={() => navigate("chat")}>Back to messages</button>}
        </section>}
      </main>
      {drawer && current && <aside className="drawer" aria-label="Conversation details">
        <div className="drawer-head"><h2>Details</h2><IconButton name="close" label="Close details" onClick={() => setDrawer(false)} /></div>
        <div className="drawer-intro"><Avatar person={current.group ? current : authorizations[0] || current} group={current.group} size={60} />
          <h3>{current.name}</h3>{current.group && <p className="muted small">{current.members.length} members</p>}
        </div>
        <div className="theme-picker"><h3><Glyph name="theme" size={17} /> Chat theme</h3>
          <div>{(Object.entries(themes) as [Theme, string][]).map(([value, label]) =>
            <button type="button" key={value} className="theme-option" data-theme={value}
              aria-pressed={current.theme === value} onClick={() => void mutation(() =>
                api(`/api/conversations/${selected}/theme`, "POST", { theme: value }))}>
              <span aria-hidden="true" />{label}
            </button>)}</div>
        </div>
        {current.group && <><h4>Members</h4>{current.members.map(member =>
          <div className="person" key={member.id}><Avatar person={member} size={30} presence />
            <div className="person-copy"><h3>{member.name}{viewer.id === member.id ? " (you)" : ""}</h3></div>
          </div>)}</>}
        <button className="remove iconlink" onClick={() => setDialog("delete")}><Glyph name="trash" size={16} /> Delete conversation</button>
      </aside>}
    </>}

    {panel !== "chat" && <nav className="mobile-nav mobile-only" aria-label="Mobile navigation">
      <button type="button" className={panel === "home" ? "current" : ""} onClick={() => navigate("chat")}><Glyph name="chats" />Messages</button>
      <button type="button" className={panel === "people" ? "current" : ""} onClick={() => navigate("people")}><Glyph name="people" />People</button>
      <button type="button" onClick={() => setDialog("profile")}><Glyph name="user" />Profile</button>
    </nav>}

    {menu && <><button type="button" className="menu-dismiss" aria-label="Close new conversation menu" onClick={() => setMenu(false)} />
      <div className="pop"><button type="button" onClick={() => navigate("people")}><Glyph name="mark" />New message</button>
        <button type="button" onClick={openAddContact}><Glyph name="user" />Add by email</button>
        <button type="button" onClick={() => { setDialog("group"); setMenu(false); }}><Glyph name="people" />New group</button></div></>}

    {dialog === "contact" && <AddContactDialog api={api} close={() => setDialog(null)} added={person => {
      setDialog(null);
      setPeopleSearch("");
      navigate("people");
      changed();
      toast(`${person.name} is in your contacts.`);
    }} />}
    {dialog === "group" && <GroupDialog api={api} pending={pending} close={() => setDialog(null)} create={startChat} />}
    {dialog === "profile" && <ProfileDialog api={api} viewer={me} close={() => setDialog(null)} saved={profile => {
      setMe(previous => ({ ...previous, ...profile }));
      setDialog(null);
      changed();
      toast("Profile saved");
    }} />}
    {dialog === "delete" && <Modal title="Delete conversation?" close={() => setDialog(null)}>
      <p className="hint">The conversation and its messages will be deleted for everyone in this chat.</p>
      <div className="dialog-foot"><button className="secondary" onClick={() => setDialog(null)}>Cancel</button>
        <button className="danger" disabled={pending} onClick={() => {
          setPending(true);
          void mutation(async () => {
            await api(`/api/conversations/${selected}`, "DELETE");
            setDialog(null);
            navigate("chat");
          }, "Conversation deleted").finally(() => setPending(false));
        }}>Delete</button></div>
    </Modal>}
    {notice && <div className={`toast ${notice.error ? "error-text" : ""}`} role={notice.error ? "alert" : "status"}>
      <Glyph name={notice.error ? "info" : "check"} size={15} />{notice.text}
    </div>}
  </div>;
}

function GroupDialog({ api, close, create, pending }: {
  api: RequestData; close: () => void; create: (body: { members: string[]; name: string }) => Promise<void>; pending: boolean;
}) {
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<Person[]>([]);
  const [search, setSearch] = useState("");
  const candidates = useResource<Person[]>(`/api/people?q=${encodeURIComponent(search)}`, 0, api);
  const listed = [...selected, ...(candidates?.data || []).filter(person => !selected.some(member => member.id === person.id))];
  return <Modal title="New group" close={close}>
    <form onSubmit={event => { event.preventDefault(); void create({ name, members: selected.map(person => person.id) }); }}>
      <div className="field"><label htmlFor="group-name">Group name</label><input className="input" id="group-name"
        placeholder="Enter a name" value={name} maxLength={60} required onChange={event => setName(event.target.value)} /></div>
      <div className="group-members"><h3>Add people</h3>
        <Search label="Search by name or email" value={search} change={setSearch} />
        <div className="group-list">{listed.map(person => {
          const checked = selected.some(member => member.id === person.id);
          return <label className="pick-person" key={person.id}><Avatar person={person} size={28} /><span>{person.name}</span>
            <input type="checkbox" checked={checked} disabled={!checked && selected.length >= 24}
              onChange={() => setSelected(checked ? selected.filter(member => member.id !== person.id) : [...selected, person])} />
          </label>;
        })}</div>
        {candidates?.error && <p className="error-text" role="alert">{candidates.error}</p>}
      </div>
      <div className="dialog-foot"><button className="secondary" type="button" onClick={close}>Cancel</button>
        <button className="primary" disabled={pending || selected.length < 2 || !name.trim()}>Create group</button></div>
    </form>
  </Modal>;
}

function AddContactDialog({ api, close, added }: { api: RequestData; close: () => void; added: (person: DirectoryPerson) => void }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <Modal title="Add by email" close={close}>
    <form onSubmit={async event => {
      event.preventDefault();
      setBusy(true);
      setError("");
      try {
        added(await api<DirectoryPerson>("/api/contacts", "POST", { email }));
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : "Couldn’t add this contact.");
      } finally {
        setBusy(false);
      }
    }}>
      <div className="field">
        <label htmlFor="contact-email">Email address</label>
        <input className="input" id="contact-email" type="email" placeholder="friend@example.com" value={email}
          maxLength={254} required onChange={event => { setEmail(event.target.value); setError(""); }} />
      </div>
      {error && <p className="auth-note" role="alert">{error}</p>}
      <div className="dialog-foot">
        <button className="secondary" type="button" onClick={close}>Cancel</button>
        <button className="primary" disabled={busy || !email.trim()}>{busy ? "Adding…" : "Add person"}</button>
      </div>
    </form>
  </Modal>;
}

async function preparePhoto(file: File): Promise<string> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Choose a JPG, PNG, or WebP photo.");
  }
  if (file.size > 12 * 1024 * 1024) throw new Error("Choose a photo smaller than 12 MB.");

  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("This photo couldn’t be opened.");
  });
  try {
    const cropSize = Math.min(bitmap.width, bitmap.height);
    const x = (bitmap.width - cropSize) / 2;
    const y = (bitmap.height - cropSize) / 2;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser couldn’t prepare the photo.");

    for (const size of [160, 128, 96]) {
      canvas.width = size;
      canvas.height = size;
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, x, y, cropSize, cropSize, 0, 0, size, size);
      const encoded = canvas.toDataURL("image/png").split(",")[1];
      if (encoded && encoded.length <= 85000) return encoded;
    }
    throw new Error("This photo is too detailed. Try a smaller image.");
  } finally {
    bitmap.close();
  }
}

function ProfileDialog({ api, viewer, close, saved }: {
  api: RequestData; viewer: Viewer; close: () => void; saved: (profile: ProfileDetails) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(viewer.name);
  const [photo, setPhoto] = useState<string | null>();
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const preview = photo === undefined ? viewer.avatarUrl : photo ? "data:image/png;base64," + photo : viewer.googleAvatarUrl;
  const hasCustomPhoto = photo === undefined ? viewer.hasCustomAvatar : Boolean(photo);

  return <Modal title="Profile" close={close}>
    <form onSubmit={async event => {
      event.preventDefault();
      if (busy || preparingPhoto) return;
      setBusy(true);
      setError("");
      try {
        saved(await api<ProfileDetails>("/api/profile", "POST", { name: name.trim(), avatarPng: photo }));
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : "Couldn’t save your profile.");
      } finally {
        setBusy(false);
      }
    }}>
      <div className="profile-edit">
        <Avatar person={{ ...viewer, name, avatarUrl: preview }} size={57} />
        <div className="profile-photo-actions">
          <input ref={picker} aria-label="Profile photo" type="file" accept="image/jpeg,image/png,image/webp" hidden
            disabled={busy || preparingPhoto} onChange={async event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (!file) return;
              setError("");
              setPreparingPhoto(true);
              try {
                setPhoto(await preparePhoto(file));
              } catch (failure) {
                setError(failure instanceof Error ? failure.message : "Couldn’t prepare the photo.");
              } finally {
                setPreparingPhoto(false);
              }
            }} />
          <button type="button" className="secondary" disabled={busy || preparingPhoto} onClick={() => picker.current?.click()}>
            {preparingPhoto ? "Preparing…" : preview ? "Change photo" : "Add photo"}
          </button>
          {hasCustomPhoto && <button type="button" className="link small" disabled={busy || preparingPhoto}
            onClick={() => { setPhoto(null); setError(""); }}>
            {viewer.googleAvatarUrl ? "Use Google photo" : "Remove photo"}
          </button>}
        </div>
      </div>
      <div className="profile-address">
        <span className="muted small">Account email</span>
        <p>{viewer.email}</p>
        <button className="link small" type="button" onClick={async () => {
          try {
            await navigator.clipboard.writeText(viewer.email);
            setCopyStatus("Email copied");
          } catch {
            setCopyStatus("Select the email to copy it.");
          }
        }}>Copy email</button>
        {copyStatus && <span className="muted small" role="status">{copyStatus}</span>}
      </div>
      <div className="field"><label htmlFor="display-name">Display name</label><input className="input" id="display-name"
        value={name} maxLength={60} required onChange={event => setName(event.target.value)} /></div>
      {error && <p className="auth-note" role="alert">{error}</p>}
      <div className="profile-actions"><button className="link iconlink" type="button"
        onClick={() => void signOut({ callbackUrl: "/" })}><Glyph name="logout" size={16} />Sign out</button>
        <div><button className="secondary" type="button" onClick={close}>Cancel</button>
          <button className="primary" disabled={busy || preparingPhoto || !name.trim()}>Save</button></div>
      </div>
    </form>
  </Modal>;
}
