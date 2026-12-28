import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, test } from "node:test";
import { GET as connectGet } from "../src/app/kash-network/api/tiktok/connect/route";
import { GET as callbackGet } from "../src/app/kash-network/api/tiktok/callback/route";
import { GET as sessionGet } from "../src/app/kash-network/api/tiktok/session/route";
import { POST as uploadInit } from "../src/app/kash-network/api/tiktok/upload/init/route";
import {
  allowedTikTokDemoVideo,
  isKashNetworkPath,
  tiktokChunkPlan,
  tiktokChunkRange,
} from "../src/lib/tiktok-sandbox-client";
import {
  createTikTokOAuthState,
  decryptTikTokPayload,
  encryptTikTokPayload,
  exchangeTikTokCode,
  setTikTokFetchForTests,
  TIKTOK_SANDBOX_SCOPE_STRING,
  TIKTOK_SANDBOX_SCOPES,
  TIKTOK_SESSION_COOKIE,
  TIKTOK_STATE_COOKIE,
  tiktokAuthorizeUrl,
  tiktokRedirectUri,
  verifyTikTokOAuthState,
} from "../src/lib/tiktok-sandbox";

process.env.SESSION_SECRET = process.env.SESSION_SECRET || "test-secret-please-change";

function source(file: string) {
  return readFileSync(path.join(process.cwd(), file), "utf8");
}

afterEach(() => {
  setTikTokFetchForTests(null);
  delete process.env.TIKTOK_CLIENT_KEY;
  delete process.env.TIKTOK_CLIENT_SECRET;
  delete process.env.TIKTOK_REDIRECT_URI;
});

describe("kash network tiktok sandbox", { concurrency: 1 }, () => {
  test("requests only the three App Review scopes and never publish or share kit", () => {
    assert.deepEqual([...TIKTOK_SANDBOX_SCOPES], ["user.info.basic", "video.list", "video.upload"]);
    assert.equal(TIKTOK_SANDBOX_SCOPE_STRING, "user.info.basic,video.list,video.upload");
    const lib = source("src/lib/tiktok-sandbox.ts");
    const page = source("src/components/kash-network-demo.tsx");
    assert.match(lib, /TIKTOK_SANDBOX_SCOPES = \["user.info.basic", "video.list", "video.upload"\]/);
    assert.match(lib, /inbox\/video\/init/);
    assert.equal(lib.includes("/v2/post/publish/video/init/"), false);
    assert.equal(page.includes("video.publish"), false);
    assert.equal(source("src/app/kash-network/api/tiktok/connect/route.ts").includes("video.publish"), false);
  });

  test("the demo page stays public and excludes portal marketing copy", () => {
    const page = source("src/app/kash-network/page.tsx");
    const demo = source("src/components/kash-network-demo.tsx");
    const layout = source("src/app/layout.tsx");
    assert.equal(page.includes("loadPortal"), false);
    assert.equal(page.includes("requireViewer"), false);
    assert.equal(page.includes("/login"), false);
    assert.match(demo, /Connect TikTok/);
    assert.match(demo, /Disconnect/);
    assert.match(demo, /Upload Draft to TikTok Inbox/);
    assert.match(demo, /Public videos/);
    for (const banned of ["monthly managed", "clipping", "exclusivity", "brand matching", "Creator login"]) {
      assert.equal(demo.toLowerCase().includes(banned), false);
    }
    assert.match(layout, /kashDemo \? null : <SiteFooter \/>/);
    assert.equal(isKashNetworkPath("/kash-network"), true);
    assert.equal(isKashNetworkPath("/portal/kash-network"), true);
    assert.equal(isKashNetworkPath("/kash-network/studio"), false);
    assert.equal(isKashNetworkPath("/portal/kash-network/studio"), false);
    assert.equal(isKashNetworkPath("/login"), false);
  });

  test("redirect URI prefers the explicit env value, then APP_BASE_URL with the portal mount", () => {
    process.env.TIKTOK_REDIRECT_URI = "https://www.mommamari.com/portal/kash-network/api/tiktok/callback";
    assert.equal(tiktokRedirectUri(), "https://www.mommamari.com/portal/kash-network/api/tiktok/callback");
    delete process.env.TIKTOK_REDIRECT_URI;
    const previous = process.env.APP_BASE_URL;
    process.env.APP_BASE_URL = "https://www.mommamari.com/portal";
    assert.equal(tiktokRedirectUri(), "https://www.mommamari.com/portal/kash-network/api/tiktok/callback");
    assert.equal(
      tiktokRedirectUri(new Request("http://127.0.0.1:43123/kash-network/api/tiktok/connect")),
      "https://www.mommamari.com/portal/kash-network/api/tiktok/callback",
    );
    if (previous == null) delete process.env.APP_BASE_URL;
    else process.env.APP_BASE_URL = previous;
  });

  test("OAuth state is signed, expires, and must match the cookie", async () => {
    const state = await createTikTokOAuthState();
    assert.equal(await verifyTikTokOAuthState(state, state), true);
    assert.equal(await verifyTikTokOAuthState(state, "other"), false);
    assert.equal(await verifyTikTokOAuthState(undefined, state), false);
  });

  test("session cookies encrypt tokens and do not store them in the clear", async () => {
    const packed = await encryptTikTokPayload({ accessToken: "act.secret-token", openId: "oid" });
    assert.equal(packed.includes("act.secret-token"), false);
    const read = await decryptTikTokPayload<{ accessToken: string }>(packed);
    assert.equal(read?.accessToken, "act.secret-token");
  });

  test("chunk plan follows TikTok FILE_UPLOAD rules and keeps demo clips under 50 MB", () => {
    assert.deepEqual(tiktokChunkPlan(4_194_304), { chunkSize: 4_194_304, totalChunkCount: 1 });
    const plan = tiktokChunkPlan(20_000_000);
    assert.equal(plan.chunkSize, 8 * 1024 * 1024);
    assert.equal(plan.totalChunkCount, 2);
    const last = tiktokChunkRange(plan, 20_000_000, 1);
    assert.equal(last.start, 8 * 1024 * 1024);
    assert.equal(last.end, 19_999_999);
    assert.equal(allowedTikTokDemoVideo({ name: "clip.mp4", type: "video/mp4", size: 1_000_000 }), null);
    assert.match(allowedTikTokDemoVideo({ name: "clip.mp4", type: "video/mp4", size: 51 * 1024 * 1024 }) ?? "", /50 MB/);
    assert.match(allowedTikTokDemoVideo({ name: "notes.txt", type: "text/plain", size: 12 }) ?? "", /MP4 or MOV/);
  });

  test("connect redirects to TikTok authorize with state and the three scopes", async () => {
    process.env.TIKTOK_CLIENT_KEY = "sandbox-key";
    process.env.TIKTOK_CLIENT_SECRET = "sandbox-secret";
    process.env.TIKTOK_REDIRECT_URI = "https://www.mommamari.com/portal/kash-network/api/tiktok/callback";
    const response = await connectGet(new Request("https://www.mommamari.com/portal/kash-network/api/tiktok/connect"));
    assert.equal(response.status, 307);
    const location = response.headers.get("location") ?? "";
    const url = new URL(location);
    assert.equal(url.origin + url.pathname, "https://www.tiktok.com/v2/auth/authorize/");
    assert.equal(url.searchParams.get("client_key"), "sandbox-key");
    assert.equal(url.searchParams.get("scope"), "user.info.basic,video.list,video.upload");
    assert.equal(url.searchParams.get("response_type"), "code");
    assert.equal(url.searchParams.get("redirect_uri"), "https://www.mommamari.com/portal/kash-network/api/tiktok/callback");
    assert.equal(url.searchParams.get("disable_auto_auth"), "1");
    assert.ok(url.searchParams.get("state"));
    const cookie = response.headers.get("set-cookie") ?? "";
    assert.match(cookie, new RegExp(`${TIKTOK_STATE_COOKIE}=`));
    assert.match(cookie.toLowerCase(), /httponly/);
    const authorize = tiktokAuthorizeUrl("abc", "https://www.mommamari.com/portal/kash-network/api/tiktok/callback");
    assert.equal(authorize.includes("video.publish"), false);
  });

  test("callback rejects a mismatched state and stores an encrypted session on success", async () => {
    process.env.TIKTOK_CLIENT_KEY = "sandbox-key";
    process.env.TIKTOK_CLIENT_SECRET = "sandbox-secret";
    process.env.TIKTOK_REDIRECT_URI = "https://www.mommamari.com/portal/kash-network/api/tiktok/callback";
    const denied = await callbackGet(new Request("https://www.mommamari.com/portal/kash-network/api/tiktok/callback?code=abc&state=nope"));
    assert.equal(denied.status, 307);
    assert.match(denied.headers.get("location") ?? "", /error=oauth/);

    const state = await createTikTokOAuthState();
    setTikTokFetchForTests(async (input) => {
      assert.equal(String(input), "https://open.tiktokapis.com/v2/oauth/token/");
      return new Response(JSON.stringify({
        access_token: "act.live",
        refresh_token: "rft.live",
        expires_in: 7200,
        refresh_expires_in: 86400,
        open_id: "sandbox-open-id",
        scope: "user.info.basic,video.list,video.upload",
        token_type: "Bearer",
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    const ok = await callbackGet(new Request(
      `https://www.mommamari.com/portal/kash-network/api/tiktok/callback?code=auth-code&state=${encodeURIComponent(state)}`,
      { headers: { cookie: `${TIKTOK_STATE_COOKIE}=${state}` } },
    ));
    assert.equal(ok.status, 307);
    assert.match(ok.headers.get("location") ?? "", /\/kash-network\?connected=1/);
    const cookie = ok.headers.get("set-cookie") ?? "";
    assert.match(cookie, new RegExp(`${TIKTOK_SESSION_COOKIE}=`));
    assert.equal(cookie.includes("act.live"), false);
    const exchanged = await exchangeTikTokCode("auth-code", "https://www.mommamari.com/portal/kash-network/api/tiktok/callback");
    assert.equal(exchanged.ok, true);
  });

  test("session and upload stay closed until TikTok is connected", async () => {
    process.env.TIKTOK_CLIENT_KEY = "sandbox-key";
    process.env.TIKTOK_CLIENT_SECRET = "sandbox-secret";
    const session = await sessionGet(new Request("http://localhost:43123/kash-network/api/tiktok/session"));
    const body = await session.json() as { connected: boolean };
    assert.equal(body.connected, false);
    const upload = await uploadInit(new Request("http://localhost:43123/kash-network/api/tiktok/upload/init", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: "clip.mp4", mimeType: "video/mp4", sizeBytes: 1200 }),
    }));
    assert.equal(upload.status, 401);
  });

  test("env example lists the TikTok Sandbox variables", () => {
    const env = source(".env.example");
    assert.match(env, /^TIKTOK_CLIENT_KEY=$/m);
    assert.match(env, /^TIKTOK_CLIENT_SECRET=$/m);
    assert.match(env, /^TIKTOK_REDIRECT_URI=$/m);
    assert.match(env, /^TIKTOK_SESSION_SECRET=$/m);
  });
});
