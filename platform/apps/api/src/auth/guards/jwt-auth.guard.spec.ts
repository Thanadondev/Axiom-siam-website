import { describe, it, expect, vi } from "vitest";
import { UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { JwtAuthGuard } from "./jwt-auth.guard";

const SECRET = "test-access-secret";
const ctxFor = (authorization?: string) => {
  const req: any = { headers: authorization ? { authorization } : {} };
  return { req, ctx: { switchToHttp: () => ({ getRequest: () => req }), getHandler: () => undefined, getClass: () => undefined } as any };
};
const guard = () => {
  process.env.JWT_ACCESS_SECRET = SECRET;
  return new JwtAuthGuard(new JwtService(), { getAllAndOverride: vi.fn(() => false) } as any);
};
const refusal = async (p: Promise<unknown>) => {
  const e = await p.then(() => null, x => x);
  expect(e).toBeInstanceOf(UnauthorizedException);
  return (e as UnauthorizedException).getResponse() as Record<string, unknown>;
};

describe("JwtAuthGuard", () => {
  it("lets a live token through, as its user", async () => {
    const t = await new JwtService().signAsync({ sub: "u1", role: "customer" }, { secret: SECRET, expiresIn: "15m" });
    const { req, ctx } = ctxFor(`Bearer ${t}`);
    expect(await guard().canActivate(ctx)).toBe(true);
    expect(req.user).toEqual({ id: "u1", role: "customer" });
  });

  it("marks a token that ran out token_expired: the web renews it from the refresh cookie and asks again", async () => {
    const t = await new JwtService().signAsync({ sub: "u1", role: "customer", exp: Math.floor(Date.now() / 1000) - 60 }, { secret: SECRET });
    const body = await refusal(guard().canActivate(ctxFor(`Bearer ${t}`).ctx));
    expect(body).toMatchObject({ statusCode: 401, code: "token_expired", message: "token ไม่ถูกต้องหรือหมดอายุ" });
  });

  it("asks a request with no token to sign in, without the code (nothing to renew)", async () => {
    const body = await refusal(guard().canActivate(ctxFor().ctx));
    expect(body.code).toBeUndefined();
  });
});
