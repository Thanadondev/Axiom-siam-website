import type { ReactNode } from "react";
import { pageMeta } from "../../lib/meta";

export const metadata = pageMeta(
  "แพทเทิร์นฟรี",
  "แพทเทิร์นจริงจากโรงงาน Axiom Siam แยกไฟล์ละไซส์ ดาวน์โหลดฟรี ทั้ง PDF ขนาดจริง PDF แบ่งแผ่น A4 และไฟล์ Illustrator",
  "sewing",
);

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
