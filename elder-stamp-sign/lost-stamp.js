/* 印章掛失停用：共用儲存層（SyncStore）、停用清單、異常紀錄、通行金鑰與補發 */
(function (global) {
  "use strict";
  const S = global.StampCustom;
  const KEYS = {
    revocations: "elder-stamp-sign-revocations-v1",
    anomalies: "elder-stamp-sign-anomalies-v1",
    passkeys: "elder-stamp-sign-passkeys-v1",
    signingKey: "elder-stamp-sign-revocation-signing-key-v1"
  };
  const CHANNEL = "elder-stamp-sign-sync-v1";

  function taipeiNow(d) {
    const fmt = new Intl.DateTimeFormat("zh-TW", {
      timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
    });
    const parts = fmt.formatToParts(d || new Date());
    const g = (t) => (parts.find((p) => p.type === t) || {}).value || "";
    return g("year") + "/" + g("month") + "/" + g("day") + " " + g("hour") + ":" + g("minute") + ":" + g("second") + "（台北時間）";
  }

  /* ---------- SyncStore ----------
     介面：kind、remote（是否能跨裝置同步）、get(key)、set(key, value)、subscribe(fn)。
     目前只有 LocalSyncStore：資料存在這支裝置的 localStorage，
     並用 BroadcastChannel 讓同一支裝置上的其他分頁立即同步（示範用）。
     之後接 LINE Bot 或雲端後端時，只要換成實作相同介面的 RemoteSyncStore，
     家人在另一支手機停用印章，長輩的手機就能收到。 */
  function createLocalSyncStore() {
    let channel = null;
    try { channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CHANNEL) : null; } catch (e) { channel = null; }
    const listeners = new Set();
    function notify(key, source) { for (const fn of listeners) { try { fn(key, source); } catch (e) { console.error(e); } } }
    if (channel) channel.onmessage = (ev) => { if (ev.data && ev.data.type === "changed") notify(ev.data.key, "broadcast"); };
    global.addEventListener("storage", (ev) => { if (!ev.key || Object.values(KEYS).includes(ev.key)) notify(ev.key, "storage"); });
    return {
      kind: "local",
      remote: false,
      get(key) {
        try { const raw = global.localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
      },
      set(key, value) {
        global.localStorage.setItem(key, JSON.stringify(value));
        if (channel) { try { channel.postMessage({ type: "changed", key }); } catch (e) {} }
        notify(key, "self");
      },
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
    };
  }
  const store = global.StampSyncStore || createLocalSyncStore();
  global.StampSyncStore = store;

  function arr(key) { const v = store.get(key); return Array.isArray(v) ? v : []; }

  /* ---------- 印章清單（含已停用） ---------- */
  function listStamps() {
    return S.allProfiles().map(p => Object.assign({}, p, {
      hasSignature: !!(p.signature && S.validStrokes(p.signature.strokes))
    }));
  }
  function revocations() { return arr(KEYS.revocations).filter(r => r && typeof r.profileId === "string"); }
  function revocationFor(profileId) { return revocations().find(r => r.profileId === profileId) || null; }
  function isRevoked(profileId) { return !!revocationFor(profileId); }

  function revoke(profileId, reason) {
    const p = listStamps().find(q => q.id === profileId);
    if (!p) throw new Error("找不到這顆印章。");
    const list = revocations();
    if (list.some(r => r.profileId === profileId)) return revocationFor(profileId);
    const rec = {
      profileId, stampId: S.stampId(p.fingerprint), name: p.name, label: p.label,
      fingerprint: p.fingerprint.slice(), revokedAt: new Date().toISOString(), revokedAtText: taipeiNow(),
      reason: reason || "印章遺失"
    };
    list.push(rec);
    store.set(KEYS.revocations, list);
    return rec;
  }
  // 原型不提供「恢復使用」：遺失的印章一旦停用就不再恢復，需要時補發新印章。

  /* ---------- 比對（含已停用） ---------- */
  function classify(ratios, tolerance) {
    const tol = Number.isFinite(tolerance) ? tolerance : S.TOLERANCE;
    let best = null;
    for (const p of listStamps()) {
      const err = S.l2(ratios, p.fingerprint);
      if (!best || err < best.error) best = { profile: p, error: err };
    }
    const within = !!best && best.error <= tol;
    const revoked = within && isRevoked(best.profile.id);
    return { profile: best && best.profile, error: best ? best.error : Infinity, within, revoked,
      accepted: within && !revoked, tolerance: tol };
  }

  /* ---------- 異常紀錄 ---------- */
  function anomalies() { return arr(KEYS.anomalies); }
  function logRejected(profile, error, how) {
    const list = anomalies();
    const rec = {
      id: "anom-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7),
      at: new Date().toISOString(), time: taipeiNow(),
      profileId: profile.id, stampId: S.stampId(profile.fingerprint), name: profile.name,
      error: Number.isFinite(error) ? +error.toFixed(4) : null,
      how: how || "實體印章", result: "已拒絕：印章已掛失停用"
    };
    list.unshift(rec);
    store.set(KEYS.anomalies, list.slice(0, 200));
    return rec;
  }
  function clearAnomalies() { store.set(KEYS.anomalies, []); }

  /* ---------- 補發 ---------- */
  function allKnownRatios() {
    const out = listStamps().map(p => p.fingerprint);
    for (const r of revocations()) if (Array.isArray(r.fingerprint) && r.fingerprint.length === 6) out.push(r.fingerprint);
    return out;
  }
  function uid() {
    return "custom-" + (global.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + "-" + Math.random().toString(36).slice(2));
  }
  function reissue(profileId) {
    const old = listStamps().find(q => q.id === profileId);
    if (!old) throw new Error("找不到這顆印章。");
    if (!isRevoked(profileId)) throw new Error("請先停用這顆印章，再補發新印章。");
    const known = allKnownRatios();
    const g = S.generatePattern(known);
    const fp = S.ratios(g.sockets);
    const minDiff = Math.min(...known.map(r => S.l2(fp, r)));
    if (!(minDiff > S.TOLERANCE) || minDiff < S.MIN_SEPARATION) throw new Error("新點位和既有印章太接近，請再試一次。");
    const p = {
      format: "elder-stamp-sign", version: 2, id: uid(), name: old.name,
      createdAt: new Date().toISOString(), units: "mm",
      sockets: g.sockets, fingerprint: fp, stampId: S.stampId(fp), copper: g.check.route,
      reissuedFrom: { profileId: old.id, stampId: S.stampId(old.fingerprint) }
    };
    if (old.hasSignature) {
      p.signature = { coordinateSystem: "normalized; x right, y down; aspect ratio 3:2",
        strokes: JSON.parse(JSON.stringify(old.signature.strokes)) };
    } else {
      p.signature = null; p.noSignature = true;
    }
    const list = S.loadProfiles();
    list.push(p);
    S.saveProfiles(list);
    try { global.localStorage.setItem("elder-stamp-sign-last-profile", p.id); } catch (e) {}
    return { profile: p, minDiff, old };
  }

  /* ---------- 通行金鑰（WebAuthn）紀錄 ---------- */
  function passkeys() { const v = store.get(KEYS.passkeys); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }
  function passkeyFor(profileId) { return passkeys()[profileId] || null; }
  function savePasskey(profileId, rec) { const all = passkeys(); all[profileId] = rec; store.set(KEYS.passkeys, all); }
  function removePasskey(profileId) { const all = passkeys(); delete all[profileId]; store.set(KEYS.passkeys, all); }

  /* ---------- 已簽章的停用清單（匯出／匯入） ---------- */
  function b64u(buf) {
    const b = new Uint8Array(buf); let s = "";
    for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function fromB64u(s) {
    s = String(s).replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    const bin = atob(s); const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function canonical(payload) {
    const revs = payload.revocations.map(r => ({
      profileId: r.profileId, stampId: r.stampId, name: r.name, label: r.label || "",
      fingerprint: r.fingerprint.map(x => +Number(x).toFixed(6)), revokedAt: r.revokedAt,
      revokedAtText: r.revokedAtText || "", reason: r.reason || ""
    })).sort((a, b) => a.profileId < b.profileId ? -1 : a.profileId > b.profileId ? 1 : 0);
    return JSON.stringify({ format: payload.format, version: payload.version, exportedAt: payload.exportedAt, revocations: revs });
  }
  async function signingKeyPair() {
    const saved = store.get(KEYS.signingKey);
    if (saved && saved.privateJwk && saved.publicJwk) {
      return {
        privateKey: await crypto.subtle.importKey("jwk", saved.privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]),
        publicJwk: saved.publicJwk
      };
    }
    const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const privateJwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
    const publicJwk = await crypto.subtle.exportKey("jwk", kp.publicKey);
    store.set(KEYS.signingKey, { privateJwk, publicJwk });
    return { privateKey: kp.privateKey, publicJwk };
  }
  async function exportRevocationList() {
    const payload = { format: "elder-stamp-sign-revocations", version: 1, exportedAt: new Date().toISOString(), revocations: revocations() };
    const text = canonical(payload);
    const kp = await signingKeyPair();
    const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, kp.privateKey, new TextEncoder().encode(text));
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return {
      format: payload.format, version: 1, exportedAt: payload.exportedAt,
      revocations: JSON.parse(text).revocations,
      integrity: { algorithm: "ECDSA P-256 SHA-256", publicKeyJwk: kp.publicJwk, signature: b64u(sig), sha256: Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("") },
      note: "簽章只用來確認檔案在匯出後沒有被修改，不代表簽發者身分。"
    };
  }
  async function importRevocationList(obj) {
    if (!obj || obj.format !== "elder-stamp-sign-revocations" || obj.version !== 1 || !Array.isArray(obj.revocations))
      throw new Error("這不是有效的停用清單檔。");
    for (const r of obj.revocations) {
      if (!r || typeof r.profileId !== "string" || typeof r.stampId !== "string" || !Array.isArray(r.fingerprint) || r.fingerprint.length !== 6 || !r.fingerprint.every(Number.isFinite))
        throw new Error("停用清單內容不正確。");
    }
    let verified = false;
    if (obj.integrity && obj.integrity.publicKeyJwk && obj.integrity.signature) {
      const pub = await crypto.subtle.importKey("jwk", obj.integrity.publicKeyJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
      verified = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, fromB64u(obj.integrity.signature), new TextEncoder().encode(canonical(obj)));
      if (!verified) throw new Error("停用清單的簽章驗證失敗，檔案可能被修改過。");
    }
    const list = revocations();
    let added = 0;
    for (const r of obj.revocations) {
      if (list.some(q => q.profileId === r.profileId)) continue;
      list.push({ profileId: r.profileId, stampId: r.stampId, name: String(r.name || ""), label: r.label || "",
        fingerprint: r.fingerprint.slice(), revokedAt: r.revokedAt || new Date().toISOString(),
        revokedAtText: r.revokedAtText || taipeiNow(new Date(r.revokedAt || Date.now())), reason: r.reason || "印章遺失", imported: true });
      added++;
    }
    store.set(KEYS.revocations, list);
    return { added, verified, total: obj.revocations.length };
  }

  global.StampLost = {
    KEYS, store, taipeiNow, listStamps, revocations, revocationFor, isRevoked, revoke,
    classify, anomalies, logRejected, clearAnomalies, allKnownRatios, reissue,
    passkeyFor, savePasskey, removePasskey, exportRevocationList, importRevocationList,
    b64u, fromB64u
  };
})(typeof window !== "undefined" ? window : globalThis);
