/**
 * GET /api/appwrite/site-settings?hostname=<host>
 *
 * Self-hosted implementation of the portal endpoint the app calls to learn its
 * per-domain settings (branding, OAuth app ids, suspension state).
 *
 * Runs on this project's own domain, so the app no longer depends on the
 * vendor's portal (www.derivsitemanager.site), which is behind a login page.
 *
 * Configuration (optional):
 *   APPWRITE_ENDPOINT    default https://cloud.appwrite.io/v1
 *   APPWRITE_PROJECT_ID  default inlined below (public project id)
 *   APPWRITE_DATABASE_ID default inlined below
 *   APPWRITE_API_KEY     required to read the sites collection (server-side only)
 *   SITES_COLLECTION_ID  default "sites"
 *
 * If no API key is configured, this returns a working settings document built
 * from site config instead of failing, so the app still boots.
 */

const FALLBACK = {
    endpoint: 'https://cloud.appwrite.io/v1',
    projectId: '694ecaf3002a3fdac460',
    databaseId: '694ed011002cfa2f8929',
    collectionId: 'sites',
};

const OAUTH_CLIENT_ID = '35jdllf5dF2IQdK3xsRAv';
const LEGACY_APP_ID = 65555;
const PORTAL = 'https://www.fliptrades.site';

function json(res, status, body) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.end(JSON.stringify(body));
}

function normaliseHost(raw) {
    return String(raw || '')
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/\/.*$/, '')
        .replace(/^www\./, '');
}

async function queryAppwrite(host, env) {
    const endpoint = env.APPWRITE_ENDPOINT || FALLBACK.endpoint;
    const projectId = env.APPWRITE_PROJECT_ID || FALLBACK.projectId;
    const databaseId = env.APPWRITE_DATABASE_ID || FALLBACK.databaseId;
    const collectionId = env.SITES_COLLECTION_ID || FALLBACK.collectionId;
    const apiKey = env.APPWRITE_API_KEY;
    if (!apiKey) return null;

    const headers = { 'X-Appwrite-Project': projectId, 'X-Appwrite-Key': apiKey };
    const base = `${endpoint}/databases/${databaseId}/collections/${collectionId}/documents`;
    const queries = [
        `queries[]=${encodeURIComponent(`equal("domains", "${host}")`)}`,
        'queries[]='.concat(encodeURIComponent('limit(1)')),
    ].join('&');

    const res = await fetch(`${base}?${queries}`, { headers });
    if (!res.ok) throw new Error(`Appwrite ${res.status}`);
    const payload = await res.json();
    const doc = (payload.documents || [])[0];
    return doc || null;
}

const FLIPTRADES_BRAND = Object.freeze({
    name: 'Flip Trades',
    brandName: 'Flip Trades',
    platformName: 'Flip Trades',
    siteTitle: 'Flip Trades',
});

const FLIPTRADES_DESIGN = Object.freeze({
    tabNavigationStyle: 'pills',
    botCardStyle: 'gradient',
    loaderStyle: 'trade_rings',
});

const FLIPTRADES_MARKETING_ACCOUNT = Object.freeze({
    loginid: 'ROT91632648',
    nickname: 'Marketing',
    currency: 'USD',
    account_type: 'real',
});

const FLIPTRADES_DEMO_LOGIN = 'DOT92908613';

function applyFlipTradesAccountSettings(target) {
    const list = Array.isArray(target.marketingAccounts) ? target.marketingAccounts : [];
    // Keep any other existing Marketing accounts, but make this USD ROT account explicit.
    target.marketingAccounts = [
        ...list.filter(item => {
            const id = String(item?.loginid ?? item?.loginId ?? item?.id ?? '').trim().toUpperCase();
            return id && id !== FLIPTRADES_MARKETING_ACCOUNT.loginid &&
                id !== FLIPTRADES_DEMO_LOGIN;
        }),
        FLIPTRADES_MARKETING_ACCOUNT,
    ];

    // Marketing recognition also checks specialAccounts, so the Demo login must not
    // be present there. Keep all unrelated special accounts intact.
    if (Array.isArray(target.specialAccounts)) {
        target.specialAccounts = target.specialAccounts.filter(item => {
            const id = String(item?.loginid ?? item?.loginId ?? item?.id ?? '').trim().toUpperCase();
            return id !== FLIPTRADES_DEMO_LOGIN &&
                id !== FLIPTRADES_MARKETING_ACCOUNT.loginid;
        });
    }
    return target;
}

function shape(doc, host) {
    const isFlipTrades = host === 'fliptrades.site';
    if (doc) {
        const copy = { ...doc };
        if (isFlipTrades) {
            Object.assign(copy, FLIPTRADES_BRAND, FLIPTRADES_DESIGN);
            applyFlipTradesAccountSettings(copy);
            // The app merges settingsJson over document fields, so mirror the account
            // assignment inside settingsJson as well.
            try {
                const settings = typeof copy.settingsJson === 'string'
                    ? JSON.parse(copy.settingsJson || '{}')
                    : (copy.settingsJson || {});
                if (settings && typeof settings === 'object' && !Array.isArray(settings)) {
                    Object.assign(settings, FLIPTRADES_BRAND, FLIPTRADES_DESIGN);
                    applyFlipTradesAccountSettings(settings);
                    copy.settingsJson = JSON.stringify(settings);
                }
            } catch {
                const settings = applyFlipTradesAccountSettings({
                    ...FLIPTRADES_BRAND,
                    ...FLIPTRADES_DESIGN,
                });
                copy.settingsJson = JSON.stringify(settings);
            }
        }
        if (copy.$createdAt) copy.createdAt = copy.$createdAt;
        return copy;
    }
    const fallbackBrand = isFlipTrades ? 'Flip Trades' : 'Dylantrades';
    const fallback = {
        name: fallbackBrand,
        brandName: fallbackBrand,
        platformName: fallbackBrand,
        domainList: host,
        domains: [host, `www.${host}`],
        suspended: false,
        siteTitle: fallbackBrand,
        appId: LEGACY_APP_ID,
        legacyAppId: LEGACY_APP_ID,
        legacy_app_id: LEGACY_APP_ID,
        newAppId: OAUTH_CLIENT_ID,
        new_app_id: OAUTH_CLIENT_ID,
        oauthClientId: OAUTH_CLIENT_ID,
        oauthScope: 'trade',
        portalUrl: PORTAL,
        signupUrl: 'https://track.deriv.com/_2yZaBZhr48dMjdsyM5hasGNd7ZgqdRLk/1/',
    };
    if (isFlipTrades) {
        Object.assign(fallback, FLIPTRADES_BRAND, FLIPTRADES_DESIGN);
        applyFlipTradesAccountSettings(fallback);
    }
    return fallback;
}

module.exports = async (req, res) => {
    if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
        res.statusCode = 204;
        return res.end();
    }
    if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'method_not_allowed' });

    const url = new URL(req.url, `https://${req.headers.host || 'fliptrades.site'}`);
    const host = normaliseHost(url.searchParams.get('hostname') || req.headers.host);

    let doc = null;
    let source = 'fallback';
    try {
        doc = await queryAppwrite(host, process.env);
        if (doc) source = 'appwrite';
    } catch (err) {
        // Never break the app because the settings backend is unavailable.
        source = 'fallback_after_error';
    }

    return json(res, 200, { ok: true, source, hostname: host, site: shape(doc, host) });
};
