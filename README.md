# Yao Finance 個人記帳 App v1

手機快速記帳、電腦深青毛玻璃儀表板、月薪與額外收入整理、固定繳費、Apple Pay 捷徑自動收件匣。

這是一個無 build step 的 vanilla HTML/CSS/JS PWA，可直接部署到 GitHub Pages。後端使用 Supabase Auth、Postgres Row Level Security（RLS）與 Supabase Edge Function。

## 目前狀態

- `config.js` 尚未填入 Supabase 設定時，app 會進入清楚標示的「示範／本機模式」。
- 示範模式使用瀏覽器 `localStorage` 種子資料，所有主要畫面與記帳流程都可測試。
- 填入 Supabase URL 與 publishable key 後，改為 Email／密碼登入與雲端同步。
- Apple Pay 全自動入帳需要完成 Supabase 專案、執行 schema、部署 Edge Function，並在 iPhone 設定捷徑。

## 功能

- 響應式深青極光毛玻璃 UI：電腦儀表板、手機底部導覽與中央大 `+`
- 儀表板：本月結餘、待繳、收入、預算、橘色收入曲線、虛線月平均、6M／12M、儲蓄率儀表、收入組成色塊
- 快速記帳：支出／收入／轉帳、分類格、自訂數字鍵盤、帳戶 chips、日期、商家、備註、儲存再記一筆
- 明細：行事曆與清單、搜尋、點日期補記、編輯與刪除
- 收入：月薪應領／扣款／實領／發薪日、加班費／獎金／接案／投資等額外收入組成
- 固定繳費：到期排序、標記已繳／入帳後建立交易並推進下個月、提前提醒天數
- 帳戶：期初餘額、計算餘額、信用卡待繳與繳款日
- 正確帳務邏輯：轉帳與信用卡繳款不計收支；退款／代墊回收可標記不計收入；Apple Pay 待確認紀錄立即計入支出與帳戶餘額，確認只是定案分類
- 商家分類規則與 Apple Pay 去重
- CSV 匯入預覽與中英文欄位對照、重複跳過；CSV／JSON 匯出與 JSON 還原
- PWA manifest、service worker app-shell 快取、主畫面圖示與離線開啟

## 專案結構

```text
yao-finance/
├── index.html
├── config.js                  # 只放 Supabase URL 與 publishable key
├── manifest.webmanifest
├── service-worker.js
├── css/app.css
├── js/
│   ├── logic.js               # 純計算、CSV、去重、商家規則（Node 可測）
│   ├── store.js               # 示範 localStorage / Supabase 資料層
│   └── app.js                 # UI 與互動
├── icons/
├── supabase/
│   ├── schema.sql             # 資料表、索引、RLS、token RPC
│   └── functions/apple-pay-ingest/
│       ├── index.ts           # Apple Pay 捷徑收件 Edge Function
│       └── README.md
└── tests/logic.test.js
```

## 本機執行

不要直接用 `file://` 開啟，PWA 與模組載入需要 HTTP server：

```bash
cd yao-finance
python3 -m http.server 4173
```

開啟 <http://localhost:4173>。未填 Supabase 設定時會自動使用示範資料。

執行測試：

```bash
node --test tests/logic.test.js
node --check js/logic.js
node --check js/store.js
node --check js/app.js
node --check service-worker.js
```

## Supabase 設定

### 1. 建立專案

1. 到 Supabase 建立新專案。
2. 在 Project Settings → API 取得：
   - Project URL
   - Publishable key（舊介面可能稱 anon public key）
3. 將兩者填入 `config.js`：

```js
window.YAO_FINANCE_CONFIG = {
  SUPABASE_URL: 'https://你的專案.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: '你的 publishable key'
};
```

Publishable／anon key 可以放在前端，但前提是 RLS 已正確啟用。**絕對不要**把 service-role key、secret key 或資料庫密碼放進 `config.js`、GitHub repo 或前端程式。

### 2. 建立資料表與 RLS

在 Supabase Dashboard → SQL Editor 貼上並執行：

```text
supabase/schema.sql
```

它會建立 `profiles`、`accounts`、`categories`、`transactions`、`recurring_rules`、`merchant_rules`、`shortcut_tokens`，啟用 RLS own-row policies，並建立產生／撤銷捷徑 token 的安全 RPC。捷徑 token 明文只回傳一次，資料庫只保存 SHA-256 hash。

### 3. Auth 設定

在 Supabase Dashboard → Authentication：

- 啟用 Email provider。
- 依需求決定是否開啟 Email confirmation。
- 部署後把正式網址加入 Site URL 與 Redirect URLs。

### 4. 部署 Apple Pay Edge Function

安裝並登入 Supabase CLI 後，在專案根目錄執行：

```bash
supabase link --project-ref 你的-project-ref
supabase functions deploy apple-pay-ingest --no-verify-jwt
```

`--no-verify-jwt` 是必要的，因為 iPhone 捷徑使用的是 app 專用 bearer token，不是 Supabase 使用者 JWT；Edge Function 會自行驗證 token hash。詳細說明見 `supabase/functions/apple-pay-ingest/README.md`。

Hosted Supabase Edge Functions 預設提供 `SUPABASE_URL` 與 `SUPABASE_SERVICE_ROLE_KEY` 環境變數。Service-role key 只存在 Supabase 伺服器端，絕不能寫入前端。

### 5. 第一次登入

部署或本機開啟 app 後註冊／登入。第一次登入會自動建立 profile、預設帳戶與分類。請先到「帳戶」修正期初餘額，再到「收入」填月薪設定。

## GitHub Pages 部署

1. 建立 GitHub repository，將本目錄內容推到 repo。
2. Repository → Settings → Pages。
3. Source 選擇 `Deploy from a branch`，branch 選 `main`，folder 選 `/ (root)`。
4. 等待部署後開啟 GitHub Pages 網址。
5. iPhone Safari 開啟網址 → 分享 → 加入主畫面。

若 repo 是公開的，`config.js` 內的 publishable key 會公開；這是 Supabase 前端正常用法，但必須確認 RLS 已啟用。個人財務資料本身存放在 Supabase，不在 repo 內。

## iPhone Apple Pay 捷徑設定

前提：iOS 17 以上、卡片已加入 Apple 錢包、已完成 Supabase 與 Edge Function 設定。

1. 在 app「設定 → Apple Pay 捷徑」產生 token，立刻複製保存；明文只顯示一次。
2. 開啟 iPhone「捷徑」app →「自動化」→ 新增自動化。
3. 選擇「錢包」或「交易」觸發條件，勾選要自動記帳的卡片。
4. 執行方式選「立即執行」，關閉執行通知（依 iOS 版本文字略有不同）。
5. 新增動作「取得 URL 內容」：
   - URL：`https://你的專案.supabase.co/functions/v1/apple-pay-ingest`
   - 方法：`POST`
   - 標頭：
     - `Authorization: Bearer 你的捷徑token`
     - `Content-Type: application/json`
   - 請求內文 JSON：
     - `amount`：捷徑輸入的交易金額
     - `merchant`：捷徑輸入的商家
     - `card`：捷徑輸入的卡片名稱（可選）
     - `occurred_at`：目前日期時間，ISO 8601 格式
6. 儲存後用 Apple Pay 感應付款一次，回到 app 總覽確認收件匣是否出現待確認紀錄。

捷徑 token 只能新增待確認支出，不能讀取餘額或歷史紀錄。若手機遺失或 token 外洩，立即到 app 設定撤銷並重新產生。

## 天天記帳 CSV 匯入

1. 在天天記帳匯出 CSV。
2. 在本 app「設定 → 匯入／匯出」選擇 CSV。
3. 檢查預覽的日期、類型、分類、帳戶與金額。
4. 確認匯入；系統會自動建立缺少的分類／帳戶，並跳過疑似重複紀錄。
5. 匯入後核對月份收入、支出與帳戶餘額，必要時修正期初餘額。

目前欄位對照支援常見中文與英文標題，但尚未取得使用者實際天天記帳匯出檔驗證；若欄位名稱不同，需依實際 CSV 調整 `js/logic.js` 的 `HEADER_ALIASES`。

## 安全注意事項

- 前端只能放 Supabase publishable／anon key；service-role key 只能留在 Edge Function 環境。
- 所有使用者資料表都啟用 RLS，authenticated 使用者只能存取自己的列。
- 捷徑 token 只保存 SHA-256 hash，明文只顯示一次，可撤銷。
- Edge Function 不保存完整卡號，只保存商家、金額、時間與卡片顯示名稱。
- 定期使用 JSON 備份；Supabase 免費專案長時間無活動可能暫停，日常使用與捷徑活動通常可避免，但備份仍不可少。
- 公開 GitHub repo 不應包含個人 CSV、JSON 備份、捷徑 token 或任何 secret。

## 已知限制

- 尚未連接真實 Supabase 專案，因此登入、RLS、Realtime 與 Edge Function 尚待部署後實測。
- Apple Pay 自動觸發主要適用 iPhone 錢包感應付款；實體卡、網購輸入卡號、LINE Pay 不會觸發錢包交易自動化。
- 電子發票載具自動匯入尚未實作，列為後續階段。
- iPhone 即時桌面小工具不是 PWA 能力，需原生 app 或捷徑工具方案，列為後續階段。
- 離線佇列目前涵蓋 Supabase 模式的新增交易；編輯、刪除與設定變更在離線時會提示失敗，連網後需重試。
- 固定繳費提醒目前是 app 內到期排序與提醒天數設定，尚未接推播通知。
