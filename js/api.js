/* Data layer: one interface, two back ends.
   - Supabase (production): Postgres + Auth + Storage.
   - Demo: browser localStorage, used when config.js has no Supabase keys. */
(function () {
  const NUMERIC = ["subtotal", "discount_value", "discount_amount", "total", "quantity", "unit_price", "amount"];
  const norm = r => { if (!r) return r; NUMERIC.forEach(k => { if (r[k] != null) r[k] = Number(r[k]); }); return r; };
  const DEFAULT_SETTINGS = {
    company_name: "Team Solutions LLC",
    company_address: "Office # 236,\n1st Floor Building No : 67 - Regus\nDoha D ring Doha 32522 Qatar.",
    company_phone: "+974 66230468", company_email: "admin@teamacademy.net", company_website: "https://teamacademy.qa/",
    company_tax_id: "", footer_email: "info@teamacademy.net", currency_code: "QAR", currency_suffix: "QR",
    currency_words: "Qatar Riyals", currency_subunit_words: "Dirhams", proposal_prefix: "PRO", quotation_prefix: "QT", invoice_prefix: "INV",
    next_proposal_number: "112", next_quotation_number: "1", next_invoice_number: "113", fy_start_month: "4", payment_terms_days: "30",
    default_proposal_note: "If the quantity is above 6 people, then the training program fee will be discounted by up to 20%.",
    default_invoice_note: "", bank_details: "",
    qfc_number: "01103", quote_signature: "Team Academy",
    quote_footer_line: "Team Solutions LLC |  +974 6623 0468  | Doha - Qatar", quote_footer_website: "teamacademy.net"
  };

  function fyLabel(dateStr, startMonth) {
    const [y, m] = dateStr.split("-").map(Number);
    const start = m >= startMonth ? y : y - 1;
    const p = n => String(n % 100).padStart(2, "0");
    return startMonth === 1 ? p(start) : `${p(start)}-${p(start + 1)}`;
  }

  // ------------------------------------------------------------------ Supabase
  function supabaseBackend(url, key) {
    const sb = window.supabase.createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const check = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
    const api = {
      mode: "supabase",
      async session() { return { user: null }; }, // open portal: no sign-in
      async signIn(email, password) { check(await sb.auth.signInWithPassword({ email, password })); return api.session(); },
      async signOut() { await sb.auth.signOut(); },
      async resetPassword(email) { check(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split("#")[0] })); },
      async updatePassword(password) { check(await sb.auth.updateUser({ password })); },
      onAuth(cb) { sb.auth.onAuthStateChange(cb); },
      async all(table, order = "id", asc = true) {
        const out = []; const page = 1000;
        for (let from = 0; ; from += page) {
          const rows = check(await sb.from(table).select("*").order(order, { ascending: asc }).range(from, from + page - 1));
          out.push(...rows); if (rows.length < page) break;
        }
        return out.map(norm);
      },
      async where(table, col, val, order = "id") {
        return check(await sb.from(table).select("*").eq(col, val).order(order)).map(norm);
      },
      async get(table, id) { return norm(check(await sb.from(table).select("*").eq("id", id).maybeSingle())); },
      async insert(table, row) {
        const many = Array.isArray(row);
        const data = check(await sb.from(table).insert(row).select());
        return many ? data.map(norm) : norm(data[0]);
      },
      async update(table, id, patch) { return norm(check(await sb.from(table).update(patch).eq("id", id).select())[0]); },
      async remove(table, id) { check(await sb.from(table).delete().eq("id", id)); },
      async removeWhere(table, col, val) { check(await sb.from(table).delete().eq(col, val)); },
      async nextNumber(docType, docDate) {
        const rows = check(await sb.rpc("next_document_number", { p_doc_type: docType, p_doc_date: docDate }));
        return rows[0];
      },
      async settings() {
        const s = { ...DEFAULT_SETTINGS };
        check(await sb.from("settings").select("*")).forEach(r => s[r.key] = r.value ?? "");
        return s;
      },
      async saveSettings(obj) {
        check(await sb.from("settings").upsert(Object.entries(obj).map(([key, value]) => ({ key, value: String(value ?? "") }))));
      },
      async uploadPdf(path, blob) {
        check(await sb.storage.from("documents").upload(path, blob, { upsert: true, contentType: "application/pdf" }));
        return path;
      },
      async downloadPdf(path) { return check(await sb.storage.from("documents").download(path)); },
      async deletePdf(path) { await sb.storage.from("documents").remove([path]); },
      fyLabel
    };
    return api;
  }

  // ------------------------------------------------------------------ Demo (localStorage)
  function demoBackend() {
    const KEY = "b2b_tracker_demo_v1";
    const TABLES = ["customers", "programmes", "documents", "document_items", "payments"];
    const LEGACY = { "Proposal Draft": "Draft", "Proposal Sent": "Sent", "Under Discussion": "Sent" };
    let db = JSON.parse(localStorage.getItem(KEY) || "null");
    if (!db) {
      db = { seq: {}, settings: { ...DEFAULT_SETTINGS }, pdfs: {} };
      TABLES.forEach(t => db[t] = []);
      (window.B2B_CATALOGUE || []).forEach(p => insertRow("programmes", { ...p, active: true, is_custom: false }));
      save();
    }
    // Upgrade demo data from the earlier version: engagement stage -> simple proposal status (nothing removed).
    (db.documents || []).forEach(d => {
      if (d.doc_type !== "invoice" && !d.offer_status) {
        const e = (db.engagements || []).find(x => x.id === d.engagement_id);
        d.offer_status = e ? (LEGACY[e.status] || "Accepted") : "Draft";
      }
    });
    function save() { localStorage.setItem(KEY, JSON.stringify(db)); }
    function now() { return new Date().toISOString(); }
    function insertRow(t, row) {
      db.seq[t] = (db.seq[t] || 0) + 1;
      const r = { id: db.seq[t], created_at: now(), ...row };
      if (["customers", "documents"].includes(t)) r.updated_at = r.updated_at || now();
      db[t].push(r); return r;
    }
    const clone = x => JSON.parse(JSON.stringify(x));
    const sortBy = (rows, order, asc) => rows.sort((a, b) => (a[order] > b[order] ? 1 : a[order] < b[order] ? -1 : 0) * (asc ? 1 : -1));
    const api = {
      mode: "demo",
      async session() { return { user: { email: "demo@local" } }; },
      async signIn() { return api.session(); }, async signOut() {}, onAuth() {},
      async resetPassword() {}, async updatePassword() {},
      async all(t, order = "id", asc = true) { return clone(sortBy([...db[t]], order, asc)); },
      async where(t, col, val, order = "id") { return clone(sortBy(db[t].filter(r => String(r[col]) === String(val)), order, true)); },
      async get(t, id) { return clone(db[t].find(r => String(r.id) === String(id)) || null); },
      async insert(t, row) {
        if (t === "programmes") {
          const rows = Array.isArray(row) ? row : [row];
          rows.forEach(r => { if (db.programmes.some(p => p.name.toLowerCase() === r.name.toLowerCase())) throw new Error("duplicate key value violates unique constraint \"programmes_name_key\""); });
        }
        const out = Array.isArray(row) ? row.map(r => insertRow(t, r)) : insertRow(t, row);
        save(); return clone(out);
      },
      async update(t, id, patch) {
        const r = db[t].find(x => String(x.id) === String(id)); if (!r) throw new Error("not found");
        if (t === "programmes" && patch.name && db.programmes.some(p => p.id !== r.id && p.name.toLowerCase() === patch.name.toLowerCase()))
          throw new Error("duplicate key value violates unique constraint \"programmes_name_key\"");
        Object.assign(r, patch); save(); return clone(r);
      },
      async remove(t, id) {
        if (t === "customers" && (db.documents.some(d => d.customer_id == id))) throw new Error("violates foreign key constraint");
        db[t] = db[t].filter(r => String(r.id) !== String(id));
        if (t === "documents") { db.document_items = db.document_items.filter(i => i.document_id != id); db.payments = db.payments.filter(p => p.document_id != id); }
        save();
      },
      async removeWhere(t, col, val) { db[t] = db[t].filter(r => String(r[col]) !== String(val)); save(); },
      async nextNumber(type, date) {
        const k = `next_${type}_number`;
        const prefix = db.settings[`${type}_prefix`] || DEFAULT_SETTINGS[`${type}_prefix`];
        const max = Math.max(0, ...db.documents.filter(d => d.doc_type === type).map(d => d.seq));
        let seq = Math.max(parseInt(db.settings[k] || DEFAULT_SETTINGS[k] || "1", 10), max + 1);
        const fy = fyLabel(date, parseInt(db.settings.fy_start_month || "4", 10));
        let number;
        for (;;) { number = `${prefix}/${fy}/${String(seq).padStart(4, "0")}`; if (!db.documents.some(d => d.number === number)) break; seq++; }
        db.settings[k] = String(seq + 1); save();
        return { number, seq };
      },
      async settings() { return { ...DEFAULT_SETTINGS, ...db.settings }; },
      async saveSettings(obj) { Object.assign(db.settings, obj); save(); },
      async uploadPdf(path, blob) {
        // keep demo storage small: store only the path; PDFs are regenerated on demand
        db.pdfs[path] = true; save(); return path;
      },
      async downloadPdf() { return null; },
      async deletePdf(path) { delete db.pdfs[path]; save(); },
      resetDemo() { localStorage.removeItem(KEY); },
      fyLabel
    };
    return api;
  }

  const cfg = window.B2B_CONFIG || {};
  window.api = cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY
    ? supabaseBackend(cfg.SUPABASE_URL.trim(), cfg.SUPABASE_ANON_KEY.trim())
    : demoBackend();
})();
