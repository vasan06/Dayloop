import { expect, test } from "playwright/test";

test("switches between Firebase accounts and keeps failed sign-ins and deletion confirmations isolated", async ({ page }) => {
  await page.route(url => url.pathname === "/src/lib/firebase.ts", async route => {
    const response = await route.fetch();
    const script = await response.text();
    await route.fulfill({ response, body: script.replace(/^import\.meta\.env = [^\n]+?;/m, 'import.meta.env = {"VITE_FIREBASE_API_KEY":"test-api-key","VITE_FIREBASE_AUTH_DOMAIN":"dayloop-test.firebaseapp.com","VITE_FIREBASE_PROJECT_ID":"dayloop-test","VITE_FIREBASE_APP_ID":"test-app-id"};\n') });
  });
  const token = (uid: string) => {
    const now = Math.floor(Date.now()/1000);
    return Buffer.from('{"alg":"none"}').toString("base64url") + "." + Buffer.from(JSON.stringify({ sub: uid, user_id: uid, iat: now, exp: now+3600, auth_time: now, firebase: { sign_in_provider: "password" } })).toString("base64url") + ".synthetic";
  };
  const userOf = (idToken: string) => JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString()).sub as string;
  const headers = { "access-control-allow-origin": "*" };
  const deletionOrder:string[]=[];
  await page.route("https://identitytoolkit.googleapis.com/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const body = route.request().postDataJSON() ?? {};
    if (path.endsWith("accounts:signInWithPassword")) {
      if (body.password !== "test-password") return route.fulfill({ status: 400, headers, json: { error: { message: "INVALID_LOGIN_CREDENTIALS" } } });
      const uid = body.email.split("@")[0];
      return route.fulfill({ headers, json: { localId: uid, email: body.email, idToken: token(uid), refreshToken: uid, expiresIn: "3600", registered: true } });
    }
    if (path.endsWith("accounts:delete")) { deletionOrder.push("firebase:"+userOf(body.idToken)); return route.fulfill({headers,json:{}}); }
    if (path.endsWith("accounts:lookup")) {
      const uid = userOf(body.idToken);
      return route.fulfill({ headers, json: { users: [{ localId: uid, email: uid+"@example.test", emailVerified: true, providerUserInfo: [{ providerId: "password", email: uid+"@example.test", rawId: uid+"@example.test" }] }] } });
    }
    return route.fulfill({ headers, json: {} });
  });
  await page.route("https://securetoken.googleapis.com/**", route => {
    const uid = new URLSearchParams(route.request().postData() ?? "").get("refresh_token") ?? "";
    return route.fulfill({ headers, json: { access_token: token(uid), id_token: token(uid), refresh_token: uid, expires_in: "3600", user_id: uid, token_type: "Bearer" } });
  });
  let deletionCalls = 0;
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    const authorization = route.request().headers().authorization;
    const uid = authorization ? userOf(authorization.slice(7)) : "none";
    if (path.endsWith("/profile/account-deletion")) { deletionCalls++; deletionOrder.push("database:"+uid); return route.fulfill({status:202,json:{status:"pending"}}); }
    if (path.endsWith("/profile")) return route.fulfill({ json: { item: { username: uid, display_name: uid, email: uid+"@example.test", age: 30, role: "working", tour_completed: true } } });
    if (path.endsWith("/streaks/overview")) return route.fulfill({ json: { combined: { current: 0 }, habits: [], events: [] } });
    if (path.endsWith("/notifications/center")) return route.fulfill({ json: { items: [], tasks: [], events: [], upcoming: [], native_habits: [] } });
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Email").fill("alpha@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.locator("form").getByRole("button", { name: /sign in/i }).click();
  await expect(page.getByRole("button", { name: "Open profile menu" })).toBeVisible();
  await page.goto("/profile#details");
  await expect(page.locator("#profile-email")).toHaveValue("alpha@example.test");
  await page.goto("/profile#accounts");
  await page.getByRole("button", { name: "Add account", exact: true }).click();
  await expect(page.getByRole("button", { name: /Sign out of all accounts/ })).toBeVisible();
  await page.getByRole("button", { name: /Add another account/ }).click();
  await page.locator("#switch-email").fill("beta@example.test");
  await page.locator("#switch-password").fill("wrong-password");
  await page.getByRole("button", { name: "Add and switch" }).click();
  await expect(page.locator("#switch-password")).toBeVisible();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.locator(".account-switch-row").filter({hasText:"Current"})).toContainText("alpha@example.test");
  await page.locator("#switch-password").fill("test-password");
  await page.getByRole("button", { name: "Add and switch" }).click();
  await expect(page.getByRole("button", { name: "beta @beta" })).toBeVisible({ timeout: 15000 });
  await page.goto("/profile#details");
  await expect(page.locator("#profile-email")).toHaveValue("beta@example.test");
  await page.goto("/profile#accounts");
  await page.getByRole("button", { name: /alpha@example.test/ }).click();
  await expect(page.getByRole("button", { name: "alpha @alpha" })).toBeVisible({ timeout: 15000 });
  await page.goto("/profile#details");
  await expect(page.locator("#profile-email")).toHaveValue("alpha@example.test");
  await page.goto("/profile#delete-account");
  await page.getByRole("button", { name: "Delete my account" }).click();
  await page.locator("#delete-password").fill("test-password");
  await expect(page.getByRole("button", { name: "Verify and permanently delete" })).toBeDisabled();
  await page.locator("#delete-confirmation").fill("DELETE");
  await expect(page.getByRole("button", { name: "Verify and permanently delete" })).toBeEnabled();
  expect(deletionCalls).toBe(0);
  await page.getByRole("button", { name: "Verify and permanently delete" }).click();
  await expect.poll(()=>deletionOrder).toEqual(["database:alpha","firebase:alpha"]);
  expect(deletionCalls).toBe(1);
});
