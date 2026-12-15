import { NextResponse, type NextRequest } from "next/server";
import { isOpen, OPEN_ALL, BIB_DESIGNER, TO_BIB_DESIGNER } from "./lib/launch";

/**
 * Bibs-only launch (lib/launch.ts): a page that isn't open yet shows
 * /coming-soon at its own address. The rack of kits (/shop) and the old bib
 * studio (/shop/bib, once /shop/rim) go to the bib designer (/order/bib), which
 * has the 3D, the printer and its colour chart; their code stays for the other
 * kits, which open with NEXT_PUBLIC_OPEN_ALL=1.
 */
export function middleware(req: NextRequest) {
  if (OPEN_ALL) return NextResponse.next();
  const { pathname, search } = req.nextUrl;
  const href = pathname + search;
  if (TO_BIB_DESIGNER.has(pathname.replace(/\/+$/, ""))) {
    const url = req.nextUrl.clone();
    url.pathname = BIB_DESIGNER;
    url.search = "";
    return NextResponse.redirect(url);
  }
  if (isOpen(href)) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/coming-soon";
  url.search = "";
  return NextResponse.rewrite(url);
}

export const config = {
  // pages only: not Next's own files, the font route, or files in public/ (they have an extension)
  matcher: ["/((?!_next/|api/|.*\\.[^/]+$).*)"],
};
