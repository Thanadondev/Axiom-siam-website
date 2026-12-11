"use client";

/**
 * The customer's approval of the colours before an order is placed: once ordered, the colours
 * can't be changed. The API refuses an order designed on the web without it (colorsApproved);
 * the order keeps the approval, with when and by whom.
 */
export default function ColorApproval({
  checked, onChange, warn = false, id = "colors-approved",
  text = "ฉันตรวจสีทั้งหมดแล้ว และเข้าใจว่าเมื่อยืนยันสั่งผลิต จะเปลี่ยนสีไม่ได้",
  hint = "สีบนจออาจต่างจากของจริงเล็กน้อย ดูชาร์ตสีและรูปผ้าที่พิมพ์จริงก่อนยืนยัน",
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  /** asked to order without it: drawn in the warning colour */
  warn?: boolean;
  id?: string;
  text?: string;
  hint?: string;
}) {
  return (
    <label className="color-approval" htmlFor={id} data-warn={warn && !checked ? "" : undefined}>
      <input id={id} type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span>
        <b>{text}</b>
        {hint && <small>{hint}</small>}
      </span>
    </label>
  );
}
