/* Googleドライブ バックアップ / 復元
 * Google Identity Services (GIS) のトークンクライアントを使用。
 * 必要スコープ: https://www.googleapis.com/auth/drive
 *   - 手動作成済みのフォルダ「学習管理アプリ」に直接書き込むため、
 *     drive.file（アプリ作成ファイル限定）ではなくフルスコープを使う。
 *     本人専用アプリ（OAuthテストモード）なので審査は不要。
 *   - フォルダIDが無効な場合は同名フォルダを検索または作成してフォールバックする。
 * OAuth は https または localhost でのみ動作（file:// では利用不可）。
 */
"use strict";

const BACKUP_FILENAME = "study-backup.json";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive";

let gisLoaded = false;
let accessToken = null;
let tokenExpiry = 0;

function driveStatus(msg) {
  document.getElementById("drive-status").textContent = msg;
}

function saveDriveSettings() {
  data.settings.driveClientId = document.getElementById("drive-client-id").value.trim();
  data.settings.driveFolderId = document.getElementById("drive-folder-id").value.trim();
  saveData();
}

function loadGis() {
  return new Promise((resolve, reject) => {
    if (gisLoaded) return resolve();
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.onload = () => { gisLoaded = true; resolve(); };
    s.onerror = () => reject(new Error("Googleライブラリの読み込みに失敗しました（オフライン？）"));
    document.head.appendChild(s);
  });
}

async function getAccessToken() {
  saveDriveSettings();
  const clientId = data.settings.driveClientId;
  if (!clientId) throw new Error("OAuthクライアントIDを入力してください");
  if (location.protocol !== "https:" && location.hostname !== "localhost") {
    throw new Error("Drive連携は https または localhost で開いた場合のみ使えます");
  }
  if (accessToken && Date.now() < tokenExpiry - 60000) return accessToken;

  await loadGis();
  return new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      callback: (resp) => {
        if (resp.error) return reject(new Error("認証エラー: " + resp.error));
        accessToken = resp.access_token;
        tokenExpiry = Date.now() + (resp.expires_in || 3600) * 1000;
        resolve(accessToken);
      },
    });
    client.requestAccessToken();
  });
}

async function driveFetch(url, options = {}) {
  const token = await getAccessToken();
  const resp = await fetch(url, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, ...(options.headers || {}) },
  });
  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    throw new Error(`Drive APIエラー (${resp.status}): ${body.slice(0, 200)}`);
  }
  return resp;
}

/* 保存先フォルダを決定。設定のフォルダIDが drive.file スコープで見えない場合は
 * アプリ専用フォルダ「学習管理アプリ」を検索または作成して使う。 */
async function resolveFolderId() {
  const wanted = data.settings.driveFolderId;
  if (wanted) {
    try {
      await driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(wanted)}?fields=id`);
      return wanted;
    } catch {
      /* 見えないフォルダ → フォールバックへ */
    }
  }
  // アプリが作成したフォルダを検索
  const q = encodeURIComponent(`name='学習管理アプリ' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  const found = await (await driveFetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`)).json();
  if (found.files && found.files.length) {
    const id = found.files[0].id;
    data.settings.driveFolderId = id;
    saveData();
    return id;
  }
  // なければ作成
  const created = await (await driveFetch("https://www.googleapis.com/drive/v3/files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "学習管理アプリ", mimeType: "application/vnd.google-apps.folder" }),
  })).json();
  data.settings.driveFolderId = created.id;
  saveData();
  driveStatus("アプリ用フォルダをドライブに作成しました");
  return created.id;
}

async function findBackupFile(folderId) {
  const q = encodeURIComponent(`name='${BACKUP_FILENAME}' and '${folderId}' in parents and trashed=false`);
  const res = await (await driveFetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,modifiedTime)`)).json();
  return res.files && res.files[0];
}

async function driveBackup() {
  driveStatus("バックアップ中…");
  try {
    const folderId = await resolveFolderId();
    const existing = await findBackupFile(folderId);
    const content = JSON.stringify(data, null, 2);

    const metadata = existing
      ? {}
      : { name: BACKUP_FILENAME, parents: [folderId] };
    const boundary = "studyapp" + Date.now();
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
      JSON.stringify(metadata) +
      `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n` +
      content +
      `\r\n--${boundary}--`;

    const url = existing
      ? `https://www.googleapis.com/upload/drive/v3/files/${existing.id}?uploadType=multipart`
      : "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart";
    await driveFetch(url, {
      method: existing ? "PATCH" : "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    });
    driveStatus(`バックアップ完了（${new Date().toLocaleString("ja-JP")}）`);
    toast("Googleドライブにバックアップしました");
  } catch (e) {
    driveStatus("エラー: " + e.message);
  }
}

async function driveRestore() {
  driveStatus("復元中…");
  try {
    const folderId = await resolveFolderId();
    const file = await findBackupFile(folderId);
    if (!file) throw new Error("バックアップファイルが見つかりません。先にバックアップを実行してください");
    const resp = await driveFetch(`https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`);
    const text = await resp.text();
    importDataFromJson(text);
    driveStatus(`復元完了（バックアップ日時: ${new Date(file.modifiedTime).toLocaleString("ja-JP")}）`);
  } catch (e) {
    driveStatus("エラー: " + e.message);
  }
}

document.getElementById("drive-backup").addEventListener("click", driveBackup);
document.getElementById("drive-restore").addEventListener("click", driveRestore);
document.getElementById("drive-client-id").addEventListener("change", saveDriveSettings);
document.getElementById("drive-folder-id").addEventListener("change", saveDriveSettings);
