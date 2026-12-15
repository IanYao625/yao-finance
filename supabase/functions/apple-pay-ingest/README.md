# Apple Pay Ingest Edge Function

接收 iPhone 捷徑在 Apple Pay 感應付款後送出的金額與商家，驗證專用捷徑 token，建立待確認支出。

## 部署

在專案根目錄執行：

```bash
supabase link --project-ref 你的-project-ref
supabase functions deploy apple-pay-ingest --no-verify-jwt
```

必須使用 `--no-verify-jwt`，因為捷徑送的是 Yao Finance 專用 bearer token，不是 Supabase Auth JWT。函式會自行把 token 做 SHA-256 後到 `shortcut_tokens` 查 hash，並檢查是否已撤銷。

## 環境變數

Hosted Supabase Edge Functions 預設提供：

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

Service-role key 只在伺服器端使用，絕不能放進前端、`config.js` 或 GitHub repo。

## API

```http
POST /functions/v1/apple-pay-ingest
Authorization: Bearer yf_你的捷徑token
Content-Type: application/json
```

```json
{
  "amount": 486,
  "merchant": "全聯福利中心",
  "card": "信用卡",
  "occurred_at": "2026-12-15T12:30:00+08:00"
}
```

成功回應：

```json
{
  "ok": true,
  "duplicate": false,
  "transaction_id": "uuid",
  "status": "pending",
  "merchant": "全聯福利中心",
  "amount": 486
}
```

重複交易會回傳 `duplicate: true`，不會再次入帳。去重同時檢查 dedupe key，以及相同商家、相同金額、10 分鐘時間窗。

## iPhone 捷徑設定

1. 先在 Yao Finance「設定 → Apple Pay 捷徑」產生 token 並複製保存。
2. iPhone「捷徑」→「自動化」→ 新增自動化。
3. 選擇「錢包」或「交易」觸發條件，勾選卡片，選「立即執行」。
4. 新增「取得 URL 內容」動作：
   - URL：`https://你的專案.supabase.co/functions/v1/apple-pay-ingest`
   - 方法：POST
   - 標頭：`Authorization: Bearer 你的token`
   - 標頭：`Content-Type: application/json`
   - JSON 內文：`amount`、`merchant`、`card`、`occurred_at`
5. 用 Apple Pay 感應付款測試，確認 app 收件匣出現待確認紀錄。

## 安全模型

- Token 明文只在產生時顯示一次，資料庫只存 SHA-256 hash。
- Token 只能新增 token 擁有者的待確認支出。
- Token 不能讀取餘額、歷史紀錄或修改既有交易。
- Token 可在 app 設定中撤銷。
- 函式驗證金額、商家與時間範圍，不保存完整卡號。
