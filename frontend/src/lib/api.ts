import type { User } from "firebase/auth";
import { firebaseAuth, firebaseConfigured } from "./firebase";
import { isNativeMobile } from "./mobileData";
import { mobileRequest } from "./mobileApi";

const API_BASE = (import.meta.env.VITE_API_URL || "/api/v1").replace(/\/+$/, "");
const REQUIRE_HTTPS = isNativeMobile && import.meta.env.PROD;

export type ApiErrorBody = {
  detail?: string | Array<{ msg?: string; loc?: Array<string | number> }>;
  status_code?: number;
};

export class ApiRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly details?: ApiErrorBody["detail"],
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

function requestUrl(path: string): string {
  if (!path.startsWith("/")) {
    throw new ApiRequestError("DayLoop could not resolve the requested API path.", 400);
  }
  if (REQUIRE_HTTPS) {
    try {
      const base = new URL(API_BASE);
      if (base.protocol === "https:" && !base.username && !base.password && !base.search && !base.hash) {
        return `${base.href.replace(/\/+$/, "")}${path}`;
      }
    } catch {
      // A packaged app needs an absolute address for the remote API.
    }
    throw new ApiRequestError("DayLoop requires an HTTPS API address on Android. Check VITE_API_URL.", 400);
  }
  return `${API_BASE}${path}`;
}

async function getSessionToken(user: User, forceRefresh = false): Promise<string> {
  try {
    return await user.getIdToken(forceRefresh);
  } catch (error) {
    if (!forceRefresh && error && typeof error === "object" && "code" in error && error.code === "auth/network-request-failed") {
      throw new ApiRequestError("DayLoop could not check your session. Check your connection and try again.", 0);
    }
    throw new ApiRequestError("Your session has expired. Please sign in again.", 401);
  }
}

async function directApiRequest<T>(path: string, options: RequestInit, user: User | null): Promise<T> {
  const url = requestUrl(path);
  const ensureCurrentSession = () => {
    if ((firebaseAuth?.currentUser ?? null) !== user) {
      throw new ApiRequestError("Your DayLoop session changed. Please try again.", 401);
    }
  };
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort("timeout"), options.body instanceof FormData ? 180_000 : path.startsWith("/drive/") ? 55_000 : (options.method ?? "GET").toUpperCase() === "GET" ? 45_000 : 20_000);
  const cancel = () => controller.abort("cancelled");
  if (options.signal?.aborted) cancel();
  else options.signal?.addEventListener("abort", cancel, { once: true });
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (import.meta.env.DEV && !firebaseConfigured) {
    headers.set("X-DayLoop-Dev-User", "primary");
  }
  let response: Response;
  try {
    ensureCurrentSession();
    if (user) headers.set("Authorization", "Bearer " + await getSessionToken(user));
    if (!navigator.onLine) throw new ApiRequestError("No internet connection. Check your network and try again.", 0);
    const request = () => {
      ensureCurrentSession();
      return fetch(url, {
        ...options, headers, signal: controller.signal,
        ...(REQUIRE_HTTPS ? { redirect: "error" } : {}),
      });
    };
    response = await request();
    ensureCurrentSession();
    if (response.status === 401 && user) {
      headers.set("Authorization", "Bearer " + await getSessionToken(user, true));
      response = await request();
      ensureCurrentSession();
    }
  } catch (reason) {
    ensureCurrentSession();
    if (reason instanceof ApiRequestError) throw reason;
    if (controller.signal.aborted) throw new ApiRequestError(controller.signal.reason === "timeout" ? "DayLoop did not respond in time. The server may be starting up or your connection may be unstable. Please try again." : "Request cancelled.", 0);
    throw new ApiRequestError("DayLoop could not reach the server. Check your connection and try again.", 0);
  } finally {
    window.clearTimeout(timeout);
    options.signal?.removeEventListener("abort", cancel);
  }

  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as ApiErrorBody;
    ensureCurrentSession();
    const detail = Array.isArray(body.detail)
      ? body.detail.map((item) => item.msg ?? "Invalid value").join("; ")
      : body.detail;
    const message = response.status === 401 ? "Your session has expired. Please sign in again."
      : [429, 502, 503, 504].includes(response.status) ? "DayLoop’s server is temporarily unavailable or starting up. Please try again."
      : response.status >= 500 ? "DayLoop is temporarily unavailable. Please try again."
      : detail ?? "The operation failed. Please try again.";
    throw new ApiRequestError(
      message,
      response.status,
      body.detail,
    );
  }

  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    throw new ApiRequestError("The API returned a page instead of JSON. Check VITE_API_URL and FastAPI connectivity.", response.status);
  }
  const data = await response.json() as T;
  ensureCurrentSession();
  return data;
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const user = firebaseAuth?.currentUser ?? null;
  // Keep revealed savings off the native offline cache and mutation queue.
  if (/^\/finance\/savings-ledger(?:[/?]|$)/.test(path)) return directApiRequest<T>(path, options, user);
  if (!isNativeMobile || path === "/attachments/legacy-drive" || (path === "/profile/account-deletion" || path === "/profile/shortcut-guide-open") || path.startsWith("/drive/") || path.startsWith("/admin/") || path.startsWith("/notifications/native-")) return directApiRequest<T>(path, options, user);
  return mobileRequest<T>(path, options, (url, init = {}) => directApiRequest(url, init, user));
}

// Streaming Drive downloads reuse the same Firebase session without materializing the body.
export async function openDriveOriginal(path:string, signal:AbortSignal) {
  if(!/^\/drive\/copies\/[A-Za-z0-9_-]{1,180}\/original\?checksum=[a-f0-9]{32}$/.test(path))
    throw new ApiRequestError("Invalid Drive download path.",400);
  const user=firebaseAuth?.currentUser??null;
  const headers=new Headers();
  if(import.meta.env.DEV&&!firebaseConfigured)headers.set("X-DayLoop-Dev-User","primary");
  const checkSession=()=>{
    signal.throwIfAborted();
    if((firebaseAuth?.currentUser??null)!==user)
      throw new ApiRequestError("Your DayLoop session changed. Please try again.",401);
  };
  const request=async(force=false)=>{
    checkSession();
    if(user)headers.set("Authorization","Bearer "+await getSessionToken(user,force));
    checkSession();
    return fetch(requestUrl(path),{headers,signal,redirect:"error",cache:"no-store"});
  };
  let response=await request();
  if(response.status===401&&user){await response.body?.cancel();response=await request(true);}
  if(!response.ok||!response.body) {
    const data=await response.json().catch(()=>({})) as ApiErrorBody;
    throw new ApiRequestError(typeof data.detail==="string"?data.detail:"Drive could not open this original.",response.status);
  }
  const reader=response.body.getReader();
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      try{
        checkSession();
        const chunk=await reader.read();
        checkSession();
        if(chunk.done){reader.releaseLock();controller.close();return;}
        controller.enqueue(new Uint8Array(chunk.value));
      }catch(error){await reader.cancel().catch(()=>{});reader.releaseLock();controller.error(error);}
    },
    async cancel(){try{await reader.cancel();}finally{reader.releaseLock();}},
  });
}
