"use client";

import { useEffect, useRef } from "react";

export interface ColorApprovalLabels {
  title: string;
  warn: string;
  body: string;
  hint: string;
  back: string;
  confirm: string;
}

export const COLOR_APPROVAL_TH: ColorApprovalLabels = {
  title: "ยืนยันสีก่อนสั่งผลิต",
  warn: "เมื่อยืนยันสั่งผลิตแล้ว จะเปลี่ยนสีไม่ได้",
  body: "โรงงานจะพิมพ์ตามสีที่เลือกไว้ทุกสี ตรวจให้แน่ใจก่อนกดยืนยัน",
  hint: "สีบนจออาจต่างจากของจริงเล็กน้อย ดูชาร์ตสีและรูปผ้าที่พิมพ์จริงก่อนยืนยัน",
  back: "กลับไปตรวจสี",
  confirm: "ยืนยันสี และสั่งผลิต",
};

/**
 * The window that pops up when the customer orders: once ordered, the colours can't be changed.
 * Ordering goes on only from its confirm button; the API refuses an order designed on the web
 * without that approval (colorsApproved) and keeps it on the order, with when and by whom.
 * "Back" is the button in focus, so a stray Enter doesn't order.
 */
export default function ColorApproval({ open, onBack, onConfirm, labels = COLOR_APPROVAL_TH, children }: {
  open: boolean;
  onBack: () => void;
  onConfirm: () => void;
  labels?: ColorApprovalLabels;
  /** the colours being approved, as the page can show them */
  children?: React.ReactNode;
}) {
  const backBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const was = document.activeElement as HTMLElement | null;
    backBtn.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onBack(); };
    window.addEventListener("keydown", key);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", key); document.body.style.overflow = overflow; was?.focus?.(); };
  }, [open, onBack]);
  if (!open) return null;

  return (
    <div className="cc-back" onClick={onBack}>
      <div className="ca-box" role="alertdialog" aria-modal="true" aria-labelledby="ca-title" aria-describedby="ca-warn" onClick={e => e.stopPropagation()}>
        <div className="ca-icon" aria-hidden>!</div>
        <h2 id="ca-title" className="ah2" style={{ margin: 0 }}>{labels.title}</h2>
        <p id="ca-warn" className="ca-warn">{labels.warn}</p>
        <p className="ca-body">{labels.body}</p>
        {children && <div className="ca-colors">{children}</div>}
        <p className="dim ca-hint">{labels.hint}</p>
        <div className="ca-actions">
          <button ref={backBtn} type="button" className="abtn ghost" onClick={onBack}>{labels.back}</button>
          <button type="button" className="abtn solid" onClick={onConfirm}>{labels.confirm}</button>
        </div>
      </div>
    </div>
  );
}
