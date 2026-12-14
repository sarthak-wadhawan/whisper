"use client";

import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import type { Message, MessageKind, Timeline } from "@/lib/types";
import { isSingleEmoji } from "@/lib/validation";
import { previewTime } from "./data";
import { Avatar, Glyph, IconButton } from "./ui";

const quickReactions = [
  ["❤️", "Love"], ["👍", "Like"], ["👎", "Dislike"], ["😂", "Laugh"], ["‼️", "Emphasize"], ["❓", "Question"],
];
const suggestedEmoji = ["😀", "😂", "🥹", "😍", "😮", "😭", "😎", "🤔", "❤️", "🔥", "🎉", "✨", "🙌", "👏", "🫶", "👋", "💯", "👀", "🐱", "🐶", "🌸", "☕", "🍕", "🚀"];
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const stickerDragType = "application/x-whisper-emoji-sticker";

function isEmojiOnly(body: string) {
  const emoji = Array.from(segmenter.segment(body.replace(/\s/g, "")), part => part.segment);
  return emoji.length > 0 && emoji.length <= 3 && emoji.every(isSingleEmoji);
}

export function messageLabel(message: Message) {
  if (message.unsent) return "Message unsent";
  return message.kind === "text" ? message.body || "" : "Sticker";
}

type MessageActions = {
  onReply: (message: Message) => void;
  onAttach: (message: Message) => void;
  onDropSticker: (id: string, emoji: string) => void;
  onReaction: (id: string, emoji: string, active: boolean) => Promise<void>;
  onUnsend: (id: string) => Promise<void>;
};

function MessageRow({ message, own, showSender, actions, jump, compact = false, showReceipt = false }: {
  message: Message; own: boolean; showSender: boolean; actions: MessageActions;
  jump: (target: NonNullable<Message["replyTo"]>) => void; compact?: boolean; showReceipt?: boolean;
}) {
  const [menu, setMenu] = useState<{ left: number; top: number; above: boolean; height: number } | null>(null);
  const [moreEmoji, setMoreEmoji] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dropReady, setDropReady] = useState(false);
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number; held: boolean } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);

  function stopPress(event?: PointerEvent) {
    const start = press.current;
    if (start) clearTimeout(start.timer);
    press.current = null;
    if (event?.type === "pointerup" && start && !start.held
        && event.clientX - start.x >= 55 && Math.abs(event.clientY - start.y) < 29) {
      actions.onReply(message);
    }
  }

  useEffect(() => () => {
    if (press.current) clearTimeout(press.current.timer);
  }, []);

  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector("button")?.focus({ preventScroll: true });
    function outside(event: globalThis.PointerEvent) {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !menuButton.current?.contains(target)) setMenu(null);
    }
    function close() { setMenu(null); }
    window.addEventListener("pointerdown", outside);
    window.addEventListener("resize", close);
    const timeline = menuButton.current?.closest(".timeline-scroll");
    timeline?.addEventListener("scroll", close);
    return () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", close);
      timeline?.removeEventListener("scroll", close);
    };
  }, [menu]);

  function showMenu() {
    const bubble = menuButton.current?.parentElement?.getBoundingClientRect();
    if (!bubble) return;
    const spaceBelow = window.innerHeight - bubble.bottom;
    const above = bubble.top > spaceBelow;
    setMenu({
      left: Math.max(8, Math.min(window.innerWidth - 279, own ? bubble.right - 271 : bubble.left)),
      top: above ? bubble.top - 5 : bubble.bottom + 5,
      above,
      height: Math.max(105, (above ? bubble.top : spaceBelow) - 13),
    });
    setMoreEmoji(false);
  }

  function startPress(event: PointerEvent) {
    if (message.unsent || event.pointerType === "mouse" || !(event.target as HTMLElement).closest(".message-content")) return;
    stopPress();
    press.current = { x: event.clientX, y: event.clientY, held: false, timer: setTimeout(() => {
      if (press.current) press.current.held = true;
      showMenu();
    }, 450) };
  }

  async function pick(value: string, active = !message.reactions.find(reaction => reaction.emoji === value)?.mine) {
    if (busy || !isSingleEmoji(value)) return;
    setBusy(true);
    try {
      await actions.onReaction(message.id, value, active);
      setMenu(null);
    } finally {
      setBusy(false);
    }
  }

  const largeEmoji = message.kind === "emoji-sticker" || Boolean(message.body && isEmojiOnly(message.body));
  const quote = message.replyTo;
  return <article className={`message ${own ? "own" : ""} ${compact ? "part" : ""}`} id={`message-${message.id}`}
    aria-label={`${message.sender.name}, ${previewTime(message.createdAt)}`}
    onPointerDown={startPress} onPointerUp={stopPress} onPointerCancel={stopPress}
    onPointerMove={event => {
      const start = press.current;
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) clearTimeout(start.timer);
      if (start && Math.abs(event.clientY - start.y) >= 29) stopPress();
    }}
    onContextMenu={event => { if (!message.unsent) { event.preventDefault(); showMenu(); } }}
    onKeyDown={event => { if (event.key === "Escape" && menu) { event.stopPropagation(); setMenu(null); menuButton.current?.focus(); } }}>
    {!own && (compact ? <span className="indent" /> : <Avatar person={message.sender} size={27} />)}
    <div className="packet">
      {showSender && !own && !compact && <p className="who">{message.sender.name}</p>}
      {quote && <button type="button" className="reply-quote" onClick={() => jump(quote)}>
        <Glyph name="reply" size={13} /><span><strong>{quote.name}</strong>{quote.preview}</span>
      </button>}
      <div dir="auto" className="bubble-row">
        {!message.unsent && <button type="button" className="glyph message-menu-button" ref={menuButton}
          aria-label={`Actions for ${message.sender.name}’s message`} aria-expanded={Boolean(menu)}
          onClick={() => { if (menu) setMenu(null); else showMenu(); }}><Glyph name="menu" /></button>}
        <div className={`message-content${dropReady ? " sticker-drop" : ""}`}
          onDoubleClick={event => { if (!message.unsent && event.detail === 2) showMenu(); }}
          onDragOver={event => {
            if (message.unsent || !event.dataTransfer.types.includes(stickerDragType)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
            setDropReady(true);
          }}
          onDragLeave={event => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropReady(false);
          }}
          onDrop={event => {
            if (!event.dataTransfer.types.includes(stickerDragType)) return;
            event.preventDefault();
            setDropReady(false);
            const emoji = event.dataTransfer.getData(stickerDragType);
            if (!message.unsent && isSingleEmoji(emoji)) actions.onDropSticker(message.id, emoji);
          }}>
        {message.unsent
          ? <div dir="auto" className="bubble unsent">Message unsent</div>
          : message.kind === "keyboard-sticker"
            ? <div className="sticker-bubble">
                {/* Private stickers have their own signed-in, no-store route. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={message.stickerUrl || `/api/stickers/${message.id}`} width={112} height={112} alt="Keyboard sticker" />
              </div>
            : <div className={largeEmoji ? "sticker-bubble emoji-sticker" : "bubble"}>{message.body}</div>}
        </div>
        {message.reactions.length > 0 && <div className="reactions" aria-label="Reactions">
          {message.reactions.map(reaction => <button type="button" key={reaction.emoji} aria-pressed={reaction.mine}
            aria-label={`${reaction.emoji} ${reaction.count} ${reaction.count === 1 ? "reaction" : "reactions"}`}
            disabled={busy} onClick={() => reaction.mine ? void pick(reaction.emoji, false) : showMenu()}>
            {reaction.emoji}{reaction.count > 1 && <span>{reaction.count}</span>}
          </button>)}
        </div>}
        {menu && !message.unsent && createPortal(<div className="message-popover" ref={menuRef} role="group" aria-label="Message actions"
          style={{ left: menu.left, top: menu.top, maxHeight: menu.height, transform: menu.above ? "translateY(-100%)" : undefined }}>
          <div className="reaction-picks">{quickReactions.map(([value, label]) => <button type="button" key={value}
            title={label} aria-label={`React ${value}`} aria-pressed={message.reactions.some(reaction => reaction.emoji === value && reaction.mine)}
            disabled={busy} onClick={() => void pick(value)}>{value}</button>)}
            <IconButton name="emoji" label="More emoji" aria-expanded={moreEmoji} onClick={() => setMoreEmoji(!moreEmoji)} />
          </div>
          {moreEmoji && <EmojiChoices label="Emoji from your keyboard" onPick={value => void pick(value)} />}
          <button type="button" className="message-action" onClick={() => { setMenu(null); actions.onReply(message); }}>
            <Glyph name="reply" size={16} /> Reply
          </button>
          <button type="button" className="message-action" onClick={() => { setMenu(null); actions.onAttach(message); }}>
            <Glyph name="sticker" size={16} /> Attach sticker
          </button>
          {own && <button type="button" className="message-action remove" onClick={() => {
            setMenu(null);
            void actions.onUnsend(message.id);
          }}><Glyph name="trash" size={16} /> Unsend</button>}
        </div>, document.body)}
      </div>
      {message.stickers.length > 0 && <div className="attached-stickers" aria-label="Attached stickers">
        {message.stickers.map(sticker => <span key={sticker.id} className="sticker-attachment" title={`Sticker from ${sticker.sender}`}>
          {sticker.body || (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={sticker.url || `/api/stickers/${sticker.id}`} alt={`Sticker from ${sticker.sender}`} />
          )}
          {sticker.mine && <IconButton name="close" label="Remove attached sticker" onClick={() => void actions.onUnsend(sticker.id)} />}
        </span>)}
      </div>}
      {own && !message.unsent && showReceipt && <p className="receipt">
        {message.seenBy.length > 0 && <Glyph name="check" size={13} />}
        {message.seenBy.length > 0 ? `Seen by ${message.seenBy.map(person => person.name).join(", ")}` : `Sent at ${previewTime(message.createdAt)}`}
      </p>}
    </div>
  </article>;
}

export function TimelineView({ value, userId, group, actions, before, setBefore, error }: {
  value?: Timeline; userId: string; group: boolean; actions: MessageActions; before: string | null;
  setBefore: (cursor: string | null) => void; error?: string;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const sticky = useRef(true);
  const bottom = useRef<HTMLDivElement>(null);
  const pendingJump = useRef<string | null>(null);
  const firstMessage = value?.items[0]?.seq;
  const lastMessage = value?.items.at(-1)?.seq;
  useEffect(() => {
    sticky.current = !before;
    if (before && viewport.current) viewport.current.scrollTop = 0;
  }, [before]);
  useEffect(() => {
    if (sticky.current) bottom.current?.scrollIntoView({ block: "end" });
  }, [lastMessage, firstMessage]);

  function reveal(id: string) {
    const message = document.getElementById(`message-${id}`);
    if (!message) return false;
    message.scrollIntoView({ block: "center", behavior: "smooth" });
    message.animate([{ backgroundColor: "#b2c8ad77" }, { backgroundColor: "transparent" }], 950);
    return true;
  }

  function jump(target: NonNullable<Message["replyTo"]>) {
    if (reveal(target.id)) return;
    pendingJump.current = target.id;
    setBefore(String(BigInt(target.seq) + 1n));
  }

  useEffect(() => {
    if (value && pendingJump.current && reveal(pendingJump.current)) pendingJump.current = null;
  }, [value]);

  const items = value?.items || [];
  const lastOwn = items.findLastIndex(message => message.sender.id === userId && !message.unsent);
  return <div className="timeline-scroll" ref={viewport} onScroll={event => {
    const box = event.currentTarget;
    if (!before) sticky.current = box.scrollHeight - box.clientHeight - box.scrollTop < 85;
  }}>
    <div className="chat-main">
      {error && <p className="notice" role="alert">{error}</p>}
      {value && (items.length > 0 || before) && <div className="message-list">
        {(value.next || before) && <div className="history-controls">
          {value.next && <button className="link" onClick={() => setBefore(value.next)}>Older messages</button>}
          {before && <button className="link" onClick={() => setBefore(null)}>Latest messages</button>}
        </div>}
        {items.map((message, index) => {
          const previous = items[index - 1];
          const date = new Date(message.createdAt);
          const day = date.toDateString();
          const newDay = !previous || new Date(previous.createdAt).toDateString() !== day;
          const sameSender = !newDay && previous.sender.id === message.sender.id;
          return <div key={message.id}>
            {newDay && <div className="day">{day === new Date().toDateString() ? "Today"
              : date.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}</div>}
            <MessageRow message={message} own={message.sender.id === userId} compact={sameSender && !message.replyTo}
              showSender={group} showReceipt={index === lastOwn} actions={actions} jump={jump} />
          </div>;
        })}
        <div ref={bottom} />
      </div>}
      {value && !items.length && !before && <div className="empty">
        <div className="symbol"><Glyph name="mark" size={23} /></div><h2>Start the conversation</h2>
      </div>}
      {!value && !error && <div className="empty" role="status">Loading messages…</div>}
    </div>
  </div>;
}

export type ComposerTarget = { mode: "reply" | "sticker"; message: Message };
export type Outgoing = {
  clientId: string; kind: MessageKind; text: string; sticker?: string; replyTo?: string; stickerTarget?: string;
};

function EmojiChoices({ label, onPick, draggable = false }: {
  label: string; onPick: (emoji: string) => void; draggable?: boolean;
}) {
  const [value, setValue] = useState("");
  const entry = useRef<HTMLInputElement>(null);
  const emoji = value.trim();
  useEffect(() => { entry.current?.focus({ preventScroll: true }); }, []);
  function choose(choice: string) {
    onPick(choice);
    setValue("");
  }
  return <div className="emoji-choices">
    <div className="emoji-entry">
      <input ref={entry} aria-label={label} placeholder="Use your emoji keyboard" maxLength={64} value={value}
        onChange={event => setValue(event.target.value)} onKeyDown={event => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (isSingleEmoji(emoji)) choose(emoji);
        }} />
      <IconButton name="check" label="Choose emoji" disabled={!isSingleEmoji(emoji)} onClick={() => choose(emoji)} />
    </div>
    <div className="emoji-grid">{suggestedEmoji.map(choice =>
      <button type="button" key={choice} draggable={draggable} onClick={() => choose(choice)}
        onDragStart={event => {
          if (!draggable) return;
          event.dataTransfer.effectAllowed = "copy";
          event.dataTransfer.setData(stickerDragType, choice);
        }}>{choice}</button>)}</div>
  </div>;
}

async function keyboardSticker(file: File) {
  if (!["image/png", "image/webp"].includes(file.type) || file.size > 1_000_000) {
    throw new Error("Paste a small sticker from your keyboard.");
  }
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 160 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser couldn’t read the sticker.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    if (!pixels.some((value, i) => i % 4 === 3 && value < 128) || !pixels.some((value, i) => i % 4 === 3 && value > 128)) {
      throw new Error("Use a keyboard sticker with a transparent background.");
    }
    const encoded = canvas.toDataURL("image/png").split(",")[1];
    if (encoded.length > 87000) throw new Error("This sticker is too large.");
    return encoded;
  } finally {
    bitmap.close();
  }
}

export function Composer({ send, target, cancelTarget }: {
  send: (body: Outgoing) => Promise<void>; target: ComposerTarget | null; cancelTarget: () => void;
}) {
  const [text, setText] = useState("");
  const [picker, setPicker] = useState<"emoji" | "sticker" | null>(null);
  const [sticker, setSticker] = useState<{ kind: "emoji-sticker" | "keyboard-sticker"; value: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState("");
  const savedId = useRef<{ key: string; id: string } | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const attaching = target?.mode === "sticker";
  const activePicker = attaching && !sticker ? "sticker" : picker;
  const replyTo = target?.mode === "reply" ? target.message.id : undefined;
  const stickerTarget = attaching ? target.message.id : undefined;
  const ready = Boolean(sticker || (!attaching && text.trim()));
  useEffect(() => { if (replyTo) input.current?.focus({ preventScroll: true }); }, [replyTo]);

  function chooseEmoji(emoji: string) {
    if (activePicker === "sticker") {
      setSticker({ kind: "emoji-sticker", value: emoji });
    } else {
      const start = input.current?.selectionStart ?? text.length;
      const end = input.current?.selectionEnd ?? start;
      const next = text.slice(0, start) + emoji + text.slice(end);
      if (next.length <= 2000) {
        setText(next);
        requestAnimationFrame(() => {
          input.current?.focus();
          input.current?.setSelectionRange(start + emoji.length, start + emoji.length);
        });
      }
    }
    setPicker(null);
  }

  async function submit() {
    if (busy || preparing || !ready) return;
    const kind = sticker?.kind || "text";
    const message = sticker?.kind === "emoji-sticker" ? sticker.value : sticker ? "" : text;
    const image = sticker?.kind === "keyboard-sticker" ? sticker.value : undefined;
    const key = JSON.stringify([kind, message, image, replyTo, stickerTarget]);
    const clientId = savedId.current?.key === key ? savedId.current.id : crypto.randomUUID();
    savedId.current = { key, id: clientId };
    setBusy(true);
    setError("");
    try {
      await send({ clientId, kind, text: message, sticker: image, replyTo, stickerTarget });
      if (!sticker) setText("");
      setSticker(null);
      setPicker(null);
      savedId.current = null;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Message couldn’t be sent.");
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }

  async function paste(event: ClipboardEvent<HTMLElement>) {
    const file = event.clipboardData.files[0];
    if (!file) return;
    event.preventDefault();
    if (preparing || busy) return;
    setError("");
    setPreparing(true);
    try {
      setSticker({ kind: "keyboard-sticker", value: await keyboardSticker(file) });
      setPicker(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn’t open this keyboard sticker.");
    } finally {
      setPreparing(false);
    }
  }

  return <form className="composer" onPaste={event => void paste(event)}
    onSubmit={(event: FormEvent) => { event.preventDefault(); void submit(); }}>
    {target && <div className="composer-note"><span>
      <strong>{attaching ? "Attach sticker to" : "Replying to"} {target.message.sender.name}</strong>
      <small>{messageLabel(target.message)}</small></span>
      <IconButton name="close" label={attaching ? "Cancel sticker attachment" : "Cancel reply"} disabled={busy || preparing}
        onClick={() => { if (attaching) setSticker(null); setPicker(null); cancelTarget(); }} />
    </div>}
    {activePicker && !sticker && <div className="composer-picker" role="group" aria-label={activePicker === "emoji" ? "Emoji" : "Stickers"}>
      <EmojiChoices key={activePicker} label={activePicker === "emoji" ? "Emoji from your keyboard" : "Sticker emoji from your keyboard"}
        onPick={chooseEmoji} draggable={activePicker === "sticker" && !attaching} />
      {activePicker === "sticker" && <p>Choose an emoji or paste a sticker from your keyboard.</p>}
    </div>}
    {sticker && <div className="upload-stage">
      {sticker.kind === "emoji-sticker" ? <span className="sticker-preview">{sticker.value}</span> : (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img src={`data:image/png;base64,${sticker.value}`} alt="Keyboard sticker preview" />
      )}
      <IconButton name="close" label="Remove sticker from draft" disabled={busy} onClick={() => setSticker(null)} />
    </div>}
    {error && <p className="composer-hint error-text" role="alert">{error}</p>}
    <div className="composer-inner">
      <IconButton name="sticker" label="Stickers" aria-expanded={activePicker === "sticker"}
        className={activePicker === "sticker" ? "active" : ""} disabled={busy || preparing || attaching || Boolean(sticker)}
        onClick={() => { setPicker(picker === "sticker" ? null : "sticker"); setError(""); }} />
      <textarea className="compose-entry" ref={input} rows={text.includes("\n") ? 2 : 1}
        aria-label={replyTo ? "Write a reply" : "Write a message"} value={text}
        placeholder={attaching ? "Choose a sticker" : replyTo ? "Write a reply" : "Write a message"}
        maxLength={2000} disabled={busy || attaching} onChange={event => setText(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing &&
              window.matchMedia("(pointer: fine)").matches) {
            event.preventDefault();
            void submit();
          }
        }} />
      <IconButton name="emoji" label="Emoji" aria-expanded={activePicker === "emoji"} disabled={busy || attaching || Boolean(sticker)}
        onClick={() => setPicker(picker === "emoji" ? null : "emoji")} />
      <IconButton name="send" label={busy ? "Sending" : "Send"} type="submit" className={ready ? "send" : "send inactive"}
        disabled={busy || preparing || !ready} />
    </div>
  </form>;
}
