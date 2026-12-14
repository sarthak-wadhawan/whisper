"use client";

import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import {
  HiOutlineArrowLeft, HiOutlineArrowRightOnRectangle, HiOutlineArrowUp, HiOutlineChatBubbleBottomCenterText,
  HiOutlineChatBubbleLeftRight, HiOutlineCheck, HiOutlineEllipsisHorizontal, HiOutlineFaceSmile, HiOutlineInformationCircle,
  HiOutlineMagnifyingGlass, HiOutlinePencilSquare, HiOutlineSwatch, HiOutlineTrash, HiOutlineUser, HiOutlineUsers,
  HiOutlineXMark, HiOutlineArrowUturnLeft, HiOutlineSparkles,
} from "react-icons/hi2";
import { BsGithub } from "react-icons/bs";
import { FcGoogle } from "react-icons/fc";
import type { Person } from "@/lib/types";

const icons = {
  mark: HiOutlineChatBubbleBottomCenterText, chats: HiOutlineChatBubbleLeftRight, people: HiOutlineUsers,
  user: HiOutlineUser, new: HiOutlinePencilSquare, search: HiOutlineMagnifyingGlass, send: HiOutlineArrowUp,
  menu: HiOutlineEllipsisHorizontal, back: HiOutlineArrowLeft, close: HiOutlineXMark, check: HiOutlineCheck,
  trash: HiOutlineTrash, logout: HiOutlineArrowRightOnRectangle, info: HiOutlineInformationCircle,
  reply: HiOutlineArrowUturnLeft, emoji: HiOutlineFaceSmile, sticker: HiOutlineSparkles, theme: HiOutlineSwatch,
  google: FcGoogle, github: BsGithub,
};
export type IconName = keyof typeof icons;

export function Glyph({ name, size = 18 }: { name: IconName; size?: number }) {
  const Icon = icons[name];
  return <Icon size={size} aria-hidden="true" />;
}

export function IconButton({ name, label, className = "", ...props }: {
  name: IconName; label: string;
} & ComponentProps<"button">) {
  return <button {...props} type={props.type || "button"} className={`glyph ${className}`}
    aria-label={label} title={label}><Glyph name={name} /></button>;
}

export function Mark() {
  return <span className="mark"><Glyph name="mark" size={22} /></span>;
}

export function Avatar({ person, size = 40, presence = false, group = false }: {
  person: Pick<Person, "id" | "name" | "avatarUrl"> & { online?: boolean }; size?: number; presence?: boolean; group?: boolean;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const photo = !group && person.avatarUrl !== failedUrl ? person.avatarUrl : null;
  const initials = person.name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join("").toUpperCase() || "?";
  const colors = ["sky", "peach", "lilac", "rose", "butter", "mint"];
  const color = colors[(person.id.charCodeAt(0) || 0) % colors.length];
  return <span className={`avatar ${group ? "group" : color}`} style={{ "--size": size + "px" } as React.CSSProperties} aria-hidden="true">
    {group && <Glyph name="people" size={Math.round(size * 0.45)} />}
    {!group && !photo && initials}
    {photo && (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img className="avatar-photo" src={photo} alt="" width={size} height={size}
        referrerPolicy="no-referrer" onError={() => setFailedUrl(photo)} />
    )}
    {presence && person.online && <span className="online" />}
  </span>;
}

export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return <dialog ref={ref} className="dialog" aria-label={title}
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.currentTarget === event.target) close(); }}>
    <div className="dialog-inner">
      <div className="dialog-head"><h2>{title}</h2><IconButton name="close" label="Close" onClick={close} /></div>
      {children}
    </div>
  </dialog>;
}

export function Search({ label, value, change }: { label: string; value: string; change: (value: string) => void }) {
  return <label className="search">
    <Glyph name="search" size={16} />
    <input type="search" placeholder={label} aria-label={label} value={value} onChange={event => change(event.target.value)} />
  </label>;
}
