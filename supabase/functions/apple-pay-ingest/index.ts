// Yao Finance Apple Pay Shortcut ingest endpoint.
// Deploy with JWT verification disabled because authentication is the
// dedicated shortcut bearer token verified below:
// supabase functions deploy apple-pay-ingest --no-verify-jwt
//
// Required Supabase Edge Function secrets (server-side only):
// SUPABASE_URL
// SUPABASE_SERVICE_ROLE_KEY
// Supabase provides these by default in hosted Edge Functions.

import { createClient} from 'jsr:@supabase/supabase-js@2';

const corsHeaders = {
'Access-Control-Allow-Origin': '*',
'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
return new Response(JSON.stringify(body), {
status,
headers: {...corsHeaders, 'Content-Type': 'application/json; charset=utf-8'},
});
}

function normalizeMerchant(value: string): string {
return String(value || '')
.normalize('NFKC')
.toLowerCase()
.replace(/[\s　·・\-_/\\|()（）\[\]{}:：;；,，.。'’"“”]+/g, '')
.trim();
}

async function sha256Hex(text: string): Promise<string> {
const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function parseAmount(value: unknown): number {
if (typeof value === 'number') return value;
const cleaned = String(value?? '')
.replace(/NT\$|TWD|[$,，\s]/gi, '')
.trim();
return Number(cleaned);
}

Deno.serve(async (req: Request) => {
if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders});
if (req.method!== 'POST') return json({ ok: false, error: 'method_not_allowed'}, 405);

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if (!supabaseUrl ||!serviceRoleKey) {
return json({ ok: false, error: 'server_not_configured'}, 500);
}

const authorization = req.headers.get('Authorization') || '';
const token = authorization.replace(/^Bearer\s+/i, '').trim();
if (!token.startsWith('yf_') || token.length < 40) {
return json({ ok: false, error: 'invalid_token'}, 401);
}

let payload: Record<string, unknown>;
try {
payload = await req.json();
} catch {
return json({ ok: false, error: 'invalid_json'}, 400);
}

const amount = parseAmount(payload.amount);
const merchant = String(payload.merchant || payload.name || '').trim().slice(0, 160);
const card = String(payload.card || '').trim().slice(0, 80);
const occurredRaw = String(payload.occurred_at || payload.occurredAt || new Date().toISOString());
const occurredAt = new Date(occurredRaw);

if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) {
return json({ ok: false, error: 'invalid_amount'}, 400);
}
if (!merchant) return json({ ok: false, error: 'missing_merchant'}, 400);
if (Number.isNaN(occurredAt.getTime())) {
return json({ ok: false, error: 'invalid_occurred_at'}, 400);
}
// Reject absurd timestamps while allowing small clock differences and delayed retries.
const ageMs = Date.now() - occurredAt.getTime();
if (ageMs < -24 * 60 * 60 * 1000 || ageMs > 90 * 24 * 60 * 60 * 1000) {
return json({ ok: false, error: 'occurred_at_out_of_range'}, 400);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
auth: { persistSession: false, autoRefreshToken: false},
});

const tokenHash = await sha256Hex(token);
const { data: tokenRow, error: tokenError} = await supabase
.from('shortcut_tokens')
.select('id,user_id,revoked_at')
.eq('token_hash', tokenHash)
.is('revoked_at', null)
.maybeSingle();

if (tokenError) return json({ ok: false, error: 'token_lookup_failed'}, 500);
if (!tokenRow) return json({ ok: false, error: 'invalid_token'}, 401);

const userId = tokenRow.user_id as string;
const merchantKey = normalizeMerchant(merchant);
const bucket = Math.floor(occurredAt.getTime() / (10 * 60 * 1000));
const dedupeKey = `apple_pay|${merchantKey}|${Math.round(amount * 100)}|${bucket}`;

const { data: existingByKey, error: existingError} = await supabase
.from('transactions')
.select('id,status,occurred_at')
.eq('user_id', userId)
.eq('dedupe_key', dedupeKey)
.limit(1)
.maybeSingle();
if (existingError) return json({ ok: false, error: 'dedupe_lookup_failed'}, 500);
if (existingByKey) {
await supabase.from('shortcut_tokens').update({ last_used_at: new Date().toISOString()}).eq('id', tokenRow.id);
return json({ ok: true, duplicate: true, transaction_id: existingByKey.id});
}

// Second dedupe pass for retries that cross a 10-minute bucket boundary.
const windowStart = new Date(occurredAt.getTime() - 10 * 60 * 1000).toISOString();
const windowEnd = new Date(occurredAt.getTime() + 10 * 60 * 1000).toISOString();
const { data: nearby, error: nearbyError} = await supabase
.from('transactions')
.select('id,merchant,amount,occurred_at')
.eq('user_id', userId)
.eq('type', 'expense')
.eq('amount', amount)
.gte('occurred_at', windowStart)
.lte('occurred_at', windowEnd)
.limit(20);
if (nearbyError) return json({ ok: false, error: 'dedupe_lookup_failed'}, 500);
const duplicate = (nearby || []).find((tx) => normalizeMerchant(tx.merchant || '') === merchantKey);
if (duplicate) {
await supabase.from('shortcut_tokens').update({ last_used_at: new Date().toISOString()}).eq('id', tokenRow.id);
return json({ ok: true, duplicate: true, transaction_id: duplicate.id});
}

let categoryId: string | null = null;
let accountId: string | null = null;

const { data: rule} = await supabase
.from('merchant_rules')
.select('category_id,account_id')
.eq('user_id', userId)
.eq('merchant_key', merchantKey)
.maybeSingle();
if (rule) {
categoryId = rule.category_id;
accountId = rule.account_id;
}

if (!categoryId) {
const keywordRules: Array<[RegExp, string]> = [
[/全聯|家樂福|超市|便利商店|7-?eleven|全家|萊爾富/, '生活用品'],
[/星巴克|咖啡|餐廳|便當|小吃|麥當勞|肯德基|foodpanda|ubereats/i, '餐飲'],
[/捷運|公車|高鐵|台鐵|計程車|uber|停車|加油|中油/i, '交通'],
[/藥局|診所|醫院|牙醫/, '醫療'],
[/netflix|spotify|youtube|訂閱|apple\.com/i, '訂閱'],
];
const guessedName = keywordRules.find(([pattern]) => pattern.test(merchant))?.[1] || '其他';
const { data: category} = await supabase
.from('categories')
.select('id')
.eq('user_id', userId)
.eq('kind', 'expense')
.eq('name', guessedName)
.maybeSingle();
categoryId = category?.id?? null;
}

if (!accountId) {
const { data: accounts} = await supabase
.from('accounts')
.select('id,name,type')
.eq('user_id', userId)
.eq('archived', false)
.order('sort_order', { ascending: true});
const cardText = card.toLowerCase();
const matched = (accounts || []).find((account) =>
cardText && String(account.name).toLowerCase().includes(cardText)
);
accountId = matched?.id
|| (accounts || []).find((account) => account.type === 'credit_card')?.id
|| (accounts || [])[0]?.id
|| null;
}

const { data: inserted, error: insertError} = await supabase
.from('transactions')
.insert({
user_id: userId,
type: 'expense',
amount,
category_id: categoryId,
account_id: accountId,
merchant,
note: card? `Apple Pay 自動記帳 · ${card}`: 'Apple Pay 自動記帳',
occurred_at: occurredAt.toISOString(),
status: 'pending',
source: 'apple_pay',
exclude_from_stats: false,
dedupe_key: dedupeKey,
})
.select('id')
.single();

if (insertError) return json({ ok: false, error: 'insert_failed', detail: insertError.message}, 500);

await supabase
.from('shortcut_tokens')
.update({ last_used_at: new Date().toISOString()})
.eq('id', tokenRow.id);

return json({
ok: true,
duplicate: false,
transaction_id: inserted.id,
status: 'pending',
merchant,
amount,
});
});
