/* B2B Tracker - Team Academy. Single-page app (hash routes), data via window.api. */
(function () {
  "use strict";
  const TYPES = { proposal: "Commercial Proposal", quotation: "Quotation", invoice: "Invoice" };
  const OFFER = ["proposal", "quotation"];
  const OFFER_ST = ["Draft", "Sent", "Accepted", "Lost"];
  const INV_ST = ["Draft", "Sent", "Partially Paid", "Paid", "Overdue", "Cancelled"];
  const isLocked = d => d.doc_type === "invoice" && (d.invoice_status || "Draft") !== "Draft";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = window.B2BPdf.money, dmy = window.B2BPdf.dmy;
  const num = v => { const x = parseFloat(String(v ?? "").replace(/,/g, "")); return isNaN(x) ? 0 : x; };
  const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const view = () => $("#view");
  const nowIso = () => new Date().toISOString();
  let S = {};
  let flashMsgs = [];

  const CLS = { Paid: "green", Accepted: "green", "Partially Paid": "amber", Overdue: "red", Lost: "dark", Cancelled: "dark", Sent: "blue", Draft: "grey" };
  const badge = s => s ? `<span class="badge ${CLS[s] || "grey"}">${esc(s)}</span>` : "";
  const shortType = t => ({ proposal: "Proposal", quotation: "Quotation", invoice: "Invoice" }[t] || t);

  function flash(msg, kind = "success") { flashMsgs.push([kind, msg]); }
  function showFlash() { $("#flash").innerHTML = flashMsgs.map(([k, m]) => `<div class="alert alert-${k}">${esc(m)}</div>`).join(""); flashMsgs = []; }
  function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }
  function qs() { return Object.fromEntries(new URLSearchParams(location.hash.split("?")[1] || "")); }
  function busy(on) { document.body.classList.toggle("busy", !!on); }
  function alertErr(err) { console.error(err); flash(err.message || String(err), "danger"); showFlash(); window.scrollTo({ top: 0, behavior: "smooth" }); }
  const notFound = () => `<div class="card empty">Not found. <a href="#/">Back to the dashboard</a></div>`;

  // ------------------------------------------------------------------ status
  function paidOf(id, pays) { return r2(pays.filter(p => p.document_id === id).reduce((a, p) => a + p.amount, 0)); }
  function invStatus(d, paid) {
    if (d.invoice_status === "Cancelled") return "Cancelled";
    if ((d.total || 0) > 0 && paid >= d.total - 0.005) return "Paid";
    if ((d.invoice_status || "Draft") === "Draft" && paid <= 0) return "Draft";
    if (d.due_date && d.due_date < today()) return "Overdue";
    return paid > 0 ? "Partially Paid" : "Sent";
  }
  function withStatus(docs, pays) {
    return docs.map(d => { const paid = d.doc_type === "invoice" ? paidOf(d.id, pays) : 0;
      return { ...d, paid, balance: d.invoice_status === "Cancelled" ? 0 : Math.max((d.total || 0) - paid, 0), st: d.doc_type === "invoice" ? invStatus(d, paid) : (d.offer_status || "Draft") }; });
  }
  const byDateDesc = (a, b) => (b.doc_date > a.doc_date ? 1 : b.doc_date < a.doc_date ? -1 : b.id - a.id);

  // ------------------------------------------------------------------ PDF
  const pdfName = n => n.replace(/[\/\\]/g, "-") + ".pdf";
  async function bundle(id) {
    const doc = await api.get("documents", id); if (!doc) throw new Error("Document not found");
    return { doc, items: await api.where("document_items", "document_id", id, "position") };
  }
  async function pdfBlobFor(id) {
    const { doc, items } = await bundle(id);
    if (doc.pdf_path) { try { const b = await api.downloadPdf(doc.pdf_path); if (b) return { blob: b, doc }; } catch (e) { /* regenerate */ } }
    return { blob: (await B2BPdf.build(doc, items, S)).output("blob"), doc };
  }
  async function storePdf(id) {
    const { doc, items } = await bundle(id);
    const path = `${doc.doc_type}s/${pdfName(doc.number)}`;
    try { await api.uploadPdf(path, (await B2BPdf.build(doc, items, S)).output("blob")); await api.update("documents", id, { pdf_path: path }); }
    catch (e) { flash("Document saved, but the PDF copy could not be stored: " + e.message, "warning"); }
  }
  function download(blob, name) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
  function openPdfModal(blob, title) {
    const url = URL.createObjectURL(blob);
    const m = document.createElement("div"); m.className = "modal";
    m.innerHTML = `<div class="modal-box"><div class="modal-head"><b>${esc(title)}</b><div><a class="btn btn-sm" href="${url}" target="_blank" rel="noopener">Open in new tab</a> <button class="btn btn-sm" data-close>Close</button></div></div><iframe src="${url}#view=FitH"></iframe></div>`;
    m.addEventListener("click", e => { if (e.target === m || e.target.hasAttribute("data-close")) { m.remove(); URL.revokeObjectURL(url); } });
    document.body.appendChild(m);
  }
  const docTable = (rows, showPaid) => rows.length ? `<table class="table"><thead><tr><th>Number</th><th>Type</th><th>Customer</th><th>Date</th>
      <th class="num">Total (${esc(S.currency_suffix)})</th>${showPaid ? `<th class="num">Paid</th><th class="num">Balance</th><th>Due</th>` : ""}<th>Status</th><th></th></tr></thead><tbody>
    ${rows.map(d => `<tr><td><a href="#/documents/${d.id}"><b>${esc(d.number)}</b></a></td><td><span class="type-tag ${d.doc_type}">${shortType(d.doc_type)}</span></td>
      <td><a href="#/customers/${d.customer_id}">${esc(d.cust_company)}</a></td><td>${dmy(d.doc_date)}</td><td class="num">${money(d.total)}</td>
      ${showPaid ? `<td class="num">${money(d.paid)}</td><td class="num ${d.balance > 0 && d.st !== "Draft" ? "red-text" : ""}">${money(d.balance)}</td><td>${dmy(d.due_date)}</td>` : ""}
      <td>${badge(d.st)}</td><td class="row-actions"><a href="#" data-download="${d.id}">PDF</a></td></tr>`).join("")}</tbody></table>`
    : `<p class="empty">No documents found.</p>`;

  // ------------------------------------------------------------------ Dashboard
  async function dashboard() {
    const [docsRaw, pays] = await Promise.all([api.all("documents"), api.all("payments")]);
    const docs = withStatus(docsRaw, pays);
    const inv = docs.filter(d => d.doc_type === "invoice" && !["Draft", "Cancelled"].includes(d.st)), overdue = inv.filter(d => d.st === "Overdue");
    const sfx = `<em>${esc(S.currency_suffix)}</em>`;
    return `<div class="page-head"><h1>Dashboard</h1></div>
    <div class="kpis four">
      <a class="kpi" href="#/documents?view=offers"><span>Open proposals</span><b>${docs.filter(d => OFFER.includes(d.doc_type) && ["Draft", "Sent"].includes(d.st)).length}</b><small>Proposals and quotes in Draft or Sent</small></a>
      <a class="kpi kpi-teal" href="#/documents?view=invoices"><span>Total invoiced</span><b>${money(inv.reduce((a, d) => a + d.total, 0))} ${sfx}</b><small>Excludes draft and cancelled invoices</small></a>
      <a class="kpi" href="#/documents?view=invoices"><span>Outstanding</span><b>${money(inv.reduce((a, d) => a + d.balance, 0))} ${sfx}</b></a>
      <a class="kpi kpi-red" href="#/documents?view=invoices&status=Overdue"><span>Overdue</span><b>${overdue.length}</b><small>${money(overdue.reduce((a, d) => a + d.balance, 0))} ${esc(S.currency_suffix)} past due date</small></a>
    </div>
    <section class="card"><h2>Latest documents</h2>${docTable([...docs].sort((a, b) => b.id - a.id).slice(0, 10), false)}</section>`;
  }

  // ------------------------------------------------------------------ Customers
  const CUST_FIELDS = ["company_name", "contact_person", "email", "phone", "billing_address"];
  async function customersPage() {
    const q = (qs().q || "").toLowerCase();
    const [custs, docs] = await Promise.all([api.all("customers", "company_name"), api.all("documents")]);
    const rows = custs.filter(c => !q || [c.company_name, c.contact_person, c.email].join(" ").toLowerCase().includes(q));
    return `<div class="page-head"><h1>Customers</h1><div class="actions"><a class="btn" href="#/customers/new">Add customer</a></div></div>
    <form class="filters card" data-filter="customers"><input type="search" name="q" value="${esc(qs().q || "")}" placeholder="Search company, contact or email"><button class="btn">Search</button></form>
    <section class="card">${rows.length ? `<table class="table"><thead><tr><th>Company</th><th>Contact person</th><th>Email</th><th>Phone</th><th class="num">Documents</th><th></th></tr></thead><tbody>
    ${rows.map(c => `<tr><td><a href="#/customers/${c.id}"><b>${esc(c.company_name)}</b></a></td><td>${esc(c.contact_person)}</td><td>${esc(c.email)}</td><td>${esc(c.phone)}</td>
      <td class="num">${docs.filter(d => d.customer_id === c.id).length}</td><td class="row-actions"><a href="#/customers/${c.id}/edit">Edit</a></td></tr>`).join("")}</tbody></table>`
      : `<p class="empty">No customers found.</p>`}</section>`;
  }
  async function customerForm(id) {
    const c = id ? await api.get("customers", id) : {};
    if (id && !c) return notFound();
    const f = (k, label, type = "text", cls = "") => `<label class="${cls}">${label}<input type="${type}" name="${k}" value="${esc(c[k])}" ${k === "company_name" ? "required" : ""}></label>`;
    return `<div class="page-head"><h1>${id ? "Edit customer" : "Add customer"}</h1></div>
    <form class="card form-grid" id="custForm">${f("company_name", "Company name *", "text", "span-2")}${f("contact_person", "Contact person")}${f("email", "Email", "email")}${f("phone", "Phone number")}
      <label class="span-2">Billing address<textarea name="billing_address" rows="3" placeholder="Street, city, country">${esc(c.billing_address)}</textarea></label>
      <div class="span-2 form-actions"><button class="btn btn-primary">Save customer</button><a class="btn btn-link" href="${id ? "#/customers/" + id : "#/customers"}">Cancel</a></div></form>`;
  }
  function bindCustomerForm(id) {
    const f = $("#custForm"); if (!f) return;
    f.addEventListener("submit", async e => {
      e.preventDefault(); busy(true);
      const data = Object.fromEntries(CUST_FIELDS.map(k => [k, (f[k].value || "").trim()]));
      try {
        const row = id ? await api.update("customers", id, { ...data, updated_at: nowIso() }) : await api.insert("customers", data);
        flash(id ? "Customer updated." : "Customer added."); go("#/customers/" + row.id);
      } catch (err) { alertErr(err); } finally { busy(false); }
    });
  }
  async function customerView(id) {
    const c = await api.get("customers", id); if (!c) return notFound();
    const [docsRaw, pays] = await Promise.all([api.where("documents", "customer_id", id), api.all("payments")]);
    const docs = withStatus(docsRaw, pays).sort(byDateDesc);
    return `<div class="page-head"><div><a class="crumb" href="#/customers">← Customers</a><h1>${esc(c.company_name)}</h1></div>
      <div class="actions"><a class="btn" href="#/customers/${id}/edit">Edit</a></div></div>
    <section class="card"><dl class="details">
      <dt>Contact person</dt><dd>${esc(c.contact_person) || "—"}</dd><dt>Email</dt><dd>${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : "—"}</dd>
      <dt>Phone</dt><dd>${esc(c.phone) || "—"}</dd><dt>Billing address</dt><dd class="pre">${esc(c.billing_address) || "—"}</dd></dl></section>
    <section class="card"><h2>Proposals, quotes and invoices</h2>${docTable(docs, false)}</section>`;
  }

  // ------------------------------------------------------------------ Documents list
  async function documentsPage() {
    const f = qs(), v = f.view || "";
    const type = v === "invoices" ? "invoice" : (f.type || "");
    const [docsRaw, pays] = await Promise.all([api.all("documents"), api.all("payments")]);
    const rows = withStatus(docsRaw, pays).filter(d =>
      (type ? d.doc_type === type : v === "offers" ? OFFER.includes(d.doc_type) : true)
      && (!f.customer || (d.cust_company + " " + d.number).toLowerCase().includes(f.customer.toLowerCase()))
      && (!f.from || d.doc_date >= f.from) && (!f.to || d.doc_date <= f.to) && (!f.status || d.st === f.status)).sort(byDateDesc);
    const title = v === "invoices" ? "Invoices" : v === "offers" ? "Proposals & Quotes" : "Documents";
    const typeOpts = v === "invoices" ? [["invoice", "Invoice"]] : v === "offers" ? [["", "Proposals & quotes"], ["proposal", "Commercial Proposal"], ["quotation", "Quotation"]]
      : [["", "All types"], ["proposal", "Commercial Proposal"], ["quotation", "Quotation"], ["invoice", "Invoice"]];
    return `<div class="page-head"><h1>${title}</h1></div>
    <form class="filters card" data-filter="documents" id="docFilter"><input type="hidden" name="view" value="${esc(v)}">
      <select name="type" id="fType">${typeOpts.map(([val, l]) => `<option value="${val}" ${val === type ? "selected" : ""}>${l}</option>`).join("")}</select>
      <input type="search" name="customer" value="${esc(f.customer || "")}" placeholder="Customer or number">
      <label class="inline-label">From <input type="date" name="from" value="${esc(f.from || "")}"></label><label class="inline-label">To <input type="date" name="to" value="${esc(f.to || "")}"></label>
      <select name="status" id="fStatus" data-current="${esc(f.status || "")}"></select>
      <button class="btn">Filter</button><a class="btn btn-link" href="#/documents${v ? "?view=" + v : ""}">Reset</a></form>
    <section class="card"><p class="muted">${rows.length} document(s)</p>${docTable(rows, type === "invoice")}</section>`;
  }
  function bindDocumentsPage() {
    const t = $("#fType"), st = $("#fStatus"), v = qs().view || "";
    const fill = () => {
      const opts = t.value === "invoice" ? INV_ST : (OFFER.includes(t.value) || v === "offers") ? OFFER_ST : [...new Set([...OFFER_ST, ...INV_ST])];
      const cur = st.value || st.dataset.current;
      st.innerHTML = `<option value="">Any status</option>` + opts.map(s => `<option ${s === cur ? "selected" : ""}>${s}</option>`).join("");
    };
    t.addEventListener("change", () => { st.dataset.current = ""; st.value = ""; fill(); });
    fill();
  }

  // ------------------------------------------------------------------ Document form
  let FORM = null;
  async function documentForm(editId) {
    const p = qs();
    const [customers, progs] = await Promise.all([api.all("customers", "company_name"), api.all("programmes", "name")]);
    let mode = editId ? "edit" : "new";
    let doc = { doc_type: TYPES[p.type] ? p.type : "proposal", doc_date: today(), customer_id: p.customer ? Number(p.customer) : null, discount_type: "none", discount_value: 0, source_document_id: null };
    let items = [];
    if (editId) { const b = await bundle(editId); doc = b.doc; items = b.items;
      if (isLocked(doc)) { flash(`${doc.number} has been sent and is locked. Cancel it and issue a new invoice to make changes.`, "warning"); go("#/documents/" + editId); return ""; } }
    if (p.from) {
      const b = await bundle(p.from);
      const target = p.to === "quotation" && b.doc.doc_type === "proposal" ? "quotation" : "invoice";
      Object.assign(doc, { doc_type: target, customer_id: b.doc.customer_id, discount_type: b.doc.discount_type, discount_value: b.doc.discount_value, source_document_id: b.doc.id });
      items = b.items; mode = "convert";
      flash(`${TYPES[target]} filled in from ${b.doc.number}. Review and save.`, "info");
    }
    if (!editId) {
      doc.due_date = addDays(doc.doc_date, parseInt(S.payment_terms_days || "30", 10));
      doc.notes = doc.doc_type === "invoice" ? S.default_invoice_note : doc.doc_type === "quotation" ? "" : S.default_proposal_note;
    }
    FORM = { mode, editId, doc, items, customers, progs };
    const lock = mode !== "new";
    const X = doc.extra || {};
    const title = mode === "edit" ? `Edit ${esc(doc.number)}` : mode === "convert" ? (doc.doc_type === "quotation" ? "Create quotation" : "Convert to invoice") : "New document";
    return `<div class="page-head"><div>${editId ? `<a class="crumb" href="#/documents/${editId}">← ${esc(doc.number)}</a>` : ""}<h1>${title}</h1></div></div>
    <form id="docForm" autocomplete="off">
      <section class="card"><h2><span class="step">1</span> Document type</h2><div class="type-switch">
        ${Object.entries(TYPES).map(([t, l]) => `<label class="type-option ${lock && doc.doc_type !== t ? "disabled" : ""}"><input type="radio" name="doc_type" value="${t}" ${doc.doc_type === t ? "checked" : ""} ${lock && doc.doc_type !== t ? "disabled" : ""}><span>${l}</span></label>`).join("")}</div>
        <div class="form-grid three"><label>Date<input type="date" name="doc_date" value="${esc(doc.doc_date)}" required></label>
        <label class="invoice-only">Due date<input type="date" name="due_date" value="${esc(doc.due_date || "")}"></label></div></section>
      <section class="card"><h2><span class="step">2</span> Customer</h2>
        <div class="seg"><label><input type="radio" name="customer_mode" value="existing" ${customers.length ? "checked" : ""}> Existing customer</label>
          <label><input type="radio" name="customer_mode" value="new" ${customers.length ? "" : "checked"}> Add new customer</label></div>
        <div id="custExisting" class="form-grid"><label class="span-2">Select customer<select name="customer_id" id="customerSelect"><option value="">— Choose a customer —</option>
          ${customers.map(c => `<option value="${c.id}" ${doc.customer_id === c.id ? "selected" : ""}>${esc(c.company_name)}${c.contact_person ? " · " + esc(c.contact_person) : ""}</option>`).join("")}</select></label>
          <div class="span-2 muted" id="custCard"></div></div>
        <div id="custNew" class="form-grid" hidden><label class="span-2">Company name *<input name="new_company_name"></label><label>Contact person<input name="new_contact_person"></label>
          <label>Email<input type="email" name="new_email"></label><label>Phone number<input name="new_phone"></label>
          <label class="span-2">Billing address<textarea name="new_billing_address" rows="2"></textarea></label></div></section>
      <section class="card"><h2><span class="step">3</span> Training programmes</h2>
        <div class="picker"><input type="search" id="progSearch" placeholder="Search programmes and click to add…"><div class="picker-list" id="progList"></div>
          <button type="button" class="btn" id="addCustom">+ Custom line</button></div>
        <table class="table items"><thead><tr><th style="width:46%">Description (editable)</th><th style="width:11%">Quantity</th><th style="width:15%">Unit price (${esc(S.currency_code)})</th><th class="num" style="width:18%">Amount</th><th></th></tr></thead><tbody id="itemsBody"></tbody></table>
        <p class="empty" id="noItems">No programmes added yet.</p>
        <div class="totals"><div class="totals-row"><span>Sub total</span><b id="subtotal">0.00</b></div>
          <div class="totals-row"><span>Discount <select name="discount_type" id="discountType">
            <option value="none" ${doc.discount_type === "none" ? "selected" : ""}>None</option><option value="percent" ${doc.discount_type === "percent" ? "selected" : ""}>%</option><option value="amount" ${doc.discount_type === "amount" ? "selected" : ""}>Amount</option></select>
            <input type="number" step="0.01" min="0" name="discount_value" id="discountValue" value="${doc.discount_value || 0}"></span><b id="discountAmt">—</b></div>
          <div class="totals-row grand"><span>Total amount</span><b id="grandTotal">0.00</b></div><div class="words" id="words"></div></div></section>
      <section class="card quote-only"><h2><span class="step">4</span> Quotation letter <span class="muted small">(leave a box empty to use the text shown in grey)</span></h2>
        <div class="form-grid">
          <label class="span-2">Subject<input name="x_subject" value="${esc(X.subject)}" placeholder="Quotation for [first programme]"></label>
          <label class="span-2">Greeting<input name="x_greeting" value="${esc(X.greeting)}" placeholder="Dear [contact person],"></label>
          <label class="span-2">Opening paragraph<textarea name="x_intro" rows="2" placeholder="Thank you for your interest. Please find below our quotation for the [first programme] for your team.">${esc(X.intro)}</textarea></label>
          <label>Duration<input name="x_duration" value="${esc(X.duration)}" placeholder="e.g. 25 hours (5 hours per day x 5 days)"></label>
          <label>Training dates<input name="x_dates" value="${esc(X.dates)}" placeholder="e.g. 20 December to 24 December 2026"></label>
          <label>Time<input name="x_time" value="${esc(X.time)}" placeholder="e.g. 8:00 AM to 1:00 PM"></label>
          <label>Training mode<input name="x_mode" value="${esc(X.mode)}" placeholder="e.g. On-site training at the client's premises"></label>
          <label class="span-2">Closing line<input name="x_closing" value="${esc(X.closing)}" placeholder="We look forward to the opportunity to work with [company]."></label>
        </div><p class="muted small">Training details are printed only when filled in.</p></section>
      <section class="card"><h2><span class="step">5</span> Notes <span class="muted small">(optional)</span></h2><textarea name="notes" rows="4" placeholder="One note per line. Printed under 'Note:' on the PDF. Leave empty for no note.">${esc(doc.notes)}</textarea></section>
      <div class="sticky-actions"><button type="button" class="btn" id="previewBtn">Preview PDF</button><button type="submit" class="btn btn-primary">Save &amp; generate PDF</button>
        <a class="btn btn-link" href="${editId ? "#/documents/" + editId : "#/documents"}">Cancel</a></div></form>`;
  }

  function bindDocumentForm() {
    const F = FORM, form = $("#docForm"), body = $("#itemsBody");
    if (!form) return;
    const docType = () => ($("input[name=doc_type]:checked", form) || {}).value || "proposal";
    const applyType = () => { $$(".invoice-only", form).forEach(el => el.hidden = docType() !== "invoice"); $$(".quote-only", form).forEach(el => el.hidden = docType() !== "quotation"); };
    $$("input[name=doc_type]", form).forEach(r => r.addEventListener("change", () => {
      const n = form.notes, defs = [S.default_proposal_note || "", S.default_invoice_note || ""];
      if (F.mode === "new" && (!n.value.trim() || defs.includes(n.value))) n.value = docType() === "invoice" ? S.default_invoice_note : docType() === "quotation" ? "" : S.default_proposal_note;
      applyType();
    }));
    applyType();
    const custMode = () => $("input[name=customer_mode]:checked", form).value;
    function applyCust() { const isNew = custMode() === "new"; $("#custExisting").hidden = isNew; $("#custNew").hidden = !isNew; form.new_company_name.required = isNew; }
    function showCust() {
      const c = F.customers.find(x => String(x.id) === $("#customerSelect").value);
      $("#custCard").innerHTML = c ? [c.contact_person, c.email, c.phone, (c.billing_address || "").replace(/\n/g, ", ")].filter(Boolean).map(esc).join(" · ") : "";
    }
    $$("input[name=customer_mode]", form).forEach(r => r.addEventListener("change", applyCust));
    $("#customerSelect").addEventListener("change", showCust);
    showCust(); applyCust();

    const pax = price => { price = num(price); if (price <= 0) return ""; return `(1 PAX – ${Number.isInteger(price) ? price.toLocaleString("en-US") : money(price)} ${S.currency_code})`; };
    function addRow(it) {
      const tr = document.createElement("tr"); tr.className = "item-row";
      tr.innerHTML = `<td><input type="hidden" name="item_programme_id"><textarea name="item_description" rows="2" required></textarea>
        <input name="item_sub_note" class="sub-note" placeholder="Second line, e.g. (1 PAX – 2,500 QAR)"></td>
        <td><input type="number" name="item_quantity" step="0.01" min="0"></td><td><input type="number" name="item_unit_price" step="0.01" min="0"></td>
        <td class="num amount">0.00</td><td><button type="button" class="icon-btn remove" title="Remove line">✕</button></td>`;
      $("[name=item_programme_id]", tr).value = it.programme_id || "";
      $("[name=item_description]", tr).value = it.description || "";
      $("[name=item_quantity]", tr).value = it.quantity ?? 1;
      $("[name=item_unit_price]", tr).value = it.unit_price ?? 0;
      const sub = $("[name=item_sub_note]", tr);
      sub.value = it.sub_note || (num(it.unit_price) > 0 && !it.id ? pax(it.unit_price) : "");
      sub.dataset.auto = !sub.value || sub.value === pax(it.unit_price) ? "1" : "0";
      sub.addEventListener("input", () => sub.dataset.auto = "0");
      $("[name=item_unit_price]", tr).addEventListener("input", e => { if (sub.dataset.auto === "1") sub.value = pax(e.target.value); });
      $(".remove", tr).addEventListener("click", () => { tr.remove(); recalc(); });
      $$("input", tr).forEach(i => i.addEventListener("input", recalc));
      body.appendChild(tr); recalc(); return tr;
    }
    function collect() {
      const items = $$(".item-row", body).map((tr, i) => {
        const q = num($("[name=item_quantity]", tr).value), u = num($("[name=item_unit_price]", tr).value);
        return { programme_id: Number($("[name=item_programme_id]", tr).value) || null, description: $("[name=item_description]", tr).value.trim(),
          sub_note: $("[name=item_sub_note]", tr).value.trim(), quantity: q, unit_price: u, amount: r2(q * u), position: i };
      }).filter(i => i.description);
      const subtotal = r2(items.reduce((a, i) => a + i.amount, 0));
      const dt = form.discount_type.value, dv = num(form.discount_value.value);
      const disc = dt === "percent" ? r2(subtotal * Math.min(Math.max(dv, 0), 100) / 100) : dt === "amount" ? r2(Math.min(Math.max(dv, 0), subtotal)) : 0;
      return { items, subtotal, discount_type: dt, discount_value: dt === "none" ? 0 : dv, discount_amount: disc, total: r2(subtotal - disc) };
    }
    function recalc() {
      const sfx = " " + S.currency_suffix;
      $$(".item-row", body).forEach(tr => $(".amount", tr).textContent = money(num($("[name=item_quantity]", tr).value) * num($("[name=item_unit_price]", tr).value)) + sfx);
      const c = collect();
      $("#discountValue").hidden = c.discount_type === "none";
      $("#subtotal").textContent = money(c.subtotal) + sfx;
      $("#discountAmt").textContent = c.discount_amount ? "- " + money(c.discount_amount) + sfx : "—";
      $("#grandTotal").textContent = money(c.total) + sfx;
      $("#words").textContent = c.total > 0 ? B2BPdf.amountInWords(c.total, S.currency_words, S.currency_subunit_words) : "";
      $("#noItems").hidden = $$(".item-row", body).length > 0;
    }
    form.discount_type.addEventListener("change", recalc); form.discount_value.addEventListener("input", recalc);

    const list = $("#progList"), search = $("#progSearch");
    function renderList() {
      const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const m = F.progs.filter(p => p.active !== false && terms.every(t => p.name.toLowerCase().includes(t))).sort((a, b) => a.name.localeCompare(b.name));
      list.innerHTML = m.map(p => `<button type="button" class="picker-item" data-id="${p.id}">${esc(p.name)}<span>+ Add</span></button>`).join("")
        || `<div class="empty">No match. Use “+ Custom line”.</div>`;
    }
    search.addEventListener("focus", () => { list.classList.add("open"); renderList(); });
    search.addEventListener("input", () => { list.classList.add("open"); renderList(); });
    form.addEventListener("click", e => { if (!e.target.closest(".picker")) list.classList.remove("open"); });
    list.addEventListener("click", e => {
      const b = e.target.closest(".picker-item"); if (!b) return;
      const p = F.progs.find(x => String(x.id) === b.dataset.id);
      const tr = addRow({ programme_id: p.id, description: p.description || p.name, quantity: 1, unit_price: 0 });
      list.classList.remove("open"); search.value = "";
      $("[name=item_unit_price]", tr).focus(); $("[name=item_unit_price]", tr).select();
    });
    $("#addCustom").addEventListener("click", () => $("[name=item_description]", addRow({ description: "", quantity: 1, unit_price: 0 })).focus());
    F.items.forEach(addRow); recalc();

    const snap = c => ({ cust_company: c.company_name, cust_contact: c.contact_person || "", cust_email: c.email || "", cust_phone: c.phone || "", cust_gstin: c.gstin || "", cust_address: c.billing_address || "" });
    const newCust = () => Object.fromEntries(CUST_FIELDS.map(k => [k, (form["new_" + k].value || "").trim()]));
    function draft() {
      const c = collect(), type = docType();
      const d = { doc_type: type, doc_date: form.doc_date.value || today(), due_date: type === "invoice" ? (form.due_date.value || null) : null,
        notes: form.notes.value.trim(), subtotal: c.subtotal, discount_type: c.discount_type, discount_value: c.discount_value, discount_amount: c.discount_amount, total: c.total };
      if (type === "quotation") { d.extra = {}; ["subject", "greeting", "intro", "duration", "dates", "time", "mode", "closing"].forEach(k => { const v = form["x_" + k].value.trim(); if (v) d.extra[k] = v; }); }
      if (custMode() === "new") Object.assign(d, snap(newCust()));
      else { const cu = F.customers.find(x => String(x.id) === $("#customerSelect").value); if (cu) Object.assign(d, snap(cu)); }
      return { d, items: c.items };
    }
    $("#previewBtn").addEventListener("click", async () => {
      const { d, items } = draft();
      d.number = F.editId ? F.doc.number : `${S[d.doc_type + "_prefix"] || ""}/${api.fyLabel(d.doc_date, parseInt(S.fy_start_month || "4", 10))}/PREVIEW`;
      openPdfModal((await B2BPdf.build(d, items, S)).output("blob"), "Preview (not saved)");
    });
    form.addEventListener("submit", async e => {
      e.preventDefault();
      const { d, items } = draft();
      if (!items.length) return alertErr(new Error("Add at least one training programme line."));
      busy(true);
      try {
        if (custMode() === "new") {
          const nc = newCust(); if (!nc.company_name) throw new Error("Enter the new customer's company name.");
          d.customer_id = (await api.insert("customers", nc)).id;
        } else {
          d.customer_id = Number($("#customerSelect").value);
          if (!d.customer_id) throw new Error("Select an existing customer or add a new one.");
        }
        d.source_document_id = F.doc.source_document_id || null;
        let id = F.editId, msg;
        if (id) {
          await api.update("documents", id, { ...d, updated_at: nowIso() });
          await api.removeWhere("document_items", "document_id", id);
          msg = "Document updated and PDF regenerated.";
        } else {
          const { number, seq } = await api.nextNumber(d.doc_type, d.doc_date);
          id = (await api.insert("documents", { ...d, number, seq, invoice_status: "Draft", offer_status: "Draft" })).id;
          msg = `${TYPES[d.doc_type]} ${number} created and saved.`;
          if (d.doc_type === "quotation" && d.source_document_id) await api.update("documents", d.source_document_id, { offer_status: "Accepted", updated_at: nowIso() });
        }
        await api.insert("document_items", items.map(i => ({ ...i, document_id: id })));
        await storePdf(id);
        flash(msg); go("#/documents/" + id);
      } catch (err) { alertErr(err); } finally { busy(false); }
    });
  }

  // ------------------------------------------------------------------ Document view
  async function documentView(id) {
    const { doc, items } = await bundle(id);
    const [pays, allDocs] = await Promise.all([api.where("payments", "document_id", id, "payment_date"), api.all("documents")]);
    const paid = paidOf(doc.id, pays), bal = Math.max(doc.total - paid, 0);
    const st = doc.doc_type === "invoice" ? invStatus(doc, paid) : (doc.offer_status || "Draft");
    const source = allDocs.find(x => x.id === doc.source_document_id), invoices = allDocs.filter(x => x.source_document_id === doc.id && x.doc_type === "invoice"), quotes = allDocs.filter(x => x.source_document_id === doc.id && x.doc_type === "quotation");
    const isOffer = OFFER.includes(doc.doc_type);
    return `<div class="page-head"><div><a class="crumb" href="#/documents?view=${isOffer ? "offers" : "invoices"}">← ${isOffer ? "Proposals & Quotes" : "Invoices"}</a>
      <h1>${TYPES[doc.doc_type]} ${esc(doc.number)} ${badge(st)}</h1></div>
      <div class="actions"><button class="btn btn-primary" data-download="${id}">Download PDF</button>${isLocked(doc) ? "" : `<a class="btn" href="#/documents/${id}/edit">Edit</a>`}
      ${doc.doc_type === "proposal" && st !== "Lost" ? `<a class="btn btn-primary" href="#/documents/new?from=${id}&to=quotation">Create quotation</a>` : ""}
      ${isOffer && st === "Accepted" ? `<a class="btn ${doc.doc_type === "proposal" ? "" : "btn-primary"}" href="#/documents/new?from=${id}">Convert to invoice</a>` : ""}</div></div>
    <div class="doc-layout"><section class="card pdf-card"><iframe id="pdfFrame" title="PDF preview"></iframe></section><aside>
      <section class="card"><h2>Status</h2>
        ${isOffer ? `<form class="seg-form" id="statusForm">${OFFER_ST.map(s => `<button class="btn btn-sm ${s === st ? "btn-primary" : ""}" name="status" value="${s}">${s}</button>`).join("")}</form>
          <p class="muted small">Accepted means a confirmed B2B commitment.</p>
          ${quotes.map(x => `<div class="list-line">Quotation: <a href="#/documents/${x.id}">${esc(x.number)}</a></div>`).join("")}
          ${invoices.map(x => `<div class="list-line">Invoice: <a href="#/documents/${x.id}">${esc(x.number)}</a></div>`).join("")}`
        : doc.invoice_status === "Cancelled" ? `<p class="muted">This invoice was cancelled. It is kept for the record and counts as zero. Issue a new invoice if needed.</p>`
        : `${doc.invoice_status === "Draft" ? `<form class="seg-form" id="statusForm"><button class="btn btn-sm btn-primary" name="status" value="Draft">Draft</button><button class="btn btn-sm" name="status" value="Sent">Mark as Sent</button></form>
          <p class="muted small">Once Sent, the invoice is locked: it can no longer be edited or deleted.</p>`
          : `<p class="muted small">🔒 Sent invoices are locked. To correct one, cancel it and issue a new invoice. Partially Paid, Paid and Overdue update automatically.</p>`}
          <div class="mini-kpis three"><div><span>Total</span><b>${money(doc.total)}</b></div><div><span>Paid</span><b class="green-text">${money(paid)}</b></div><div><span>Balance</span><b class="red-text">${money(bal)}</b></div></div>
          <p class="muted">Due date: ${doc.due_date ? dmy(doc.due_date) : "—"}</p>
          ${bal > 0 && doc.invoice_status !== "Cancelled" ? `<form class="form-grid" id="payForm"><label>Amount received<input type="number" step="0.01" min="0.01" name="amount" value="${bal.toFixed(2)}" required></label>
            <label>Payment date<input type="date" name="payment_date" value="${today()}" required></label><label class="span-2">Reference<input name="reference"></label>
            <div class="span-2"><button class="btn btn-primary">Record payment</button></div></form>` : ""}
          ${pays.length ? `<table class="table compact"><thead><tr><th>Date</th><th>Reference</th><th class="num">Amount</th><th></th></tr></thead><tbody>
            ${pays.map(p => `<tr><td>${dmy(p.payment_date)}</td><td>${esc(p.reference)}</td><td class="num">${money(p.amount)}</td><td><button class="icon-btn" data-del-payment="${p.id}" title="Remove">✕</button></td></tr>`).join("")}</tbody></table>` : ""}`}
      </section>
      <section class="card"><h2>Details</h2><dl class="details">
        <dt>Customer</dt><dd><a href="#/customers/${doc.customer_id}">${esc(doc.cust_company)}</a></dd><dt>Date</dt><dd>${dmy(doc.doc_date)}</dd>
        ${source ? `<dt>From</dt><dd><a href="#/documents/${source.id}">${esc(source.number)}</a></dd>` : ""}
        <dt>Total</dt><dd><b>${money(doc.total)} ${esc(S.currency_suffix)}</b></dd></dl>
        <div class="row-gap">${!isLocked(doc) ? `<button class="btn btn-sm btn-danger" id="delDocBtn">Delete</button>`
          : doc.invoice_status !== "Cancelled" && paid <= 0 ? `<button class="btn btn-sm btn-danger" id="cancelInvBtn">Cancel invoice</button>` : ""}</div></section>
    </aside></div>`;
  }
  async function bindDocumentView(id) {
    const { blob } = await pdfBlobFor(id);
    const fr = $("#pdfFrame"); if (fr) fr.src = URL.createObjectURL(blob) + "#view=FitH";
    const doc = await api.get("documents", id);
    const sf = $("#statusForm");
    if (sf) sf.addEventListener("submit", async e => {
      e.preventDefault(); const status = e.submitter && e.submitter.value; if (!status) return;
      if (doc.doc_type === "invoice" && status === "Sent" && !confirm(`Mark ${doc.number} as Sent? After this it can no longer be edited or deleted.`)) return;
      await api.update("documents", id, { [OFFER.includes(doc.doc_type) ? "offer_status" : "invoice_status"]: status, updated_at: nowIso() });
      flash(`Status changed to ${status}.`); route();
    });
    const pf = $("#payForm");
    if (pf) pf.addEventListener("submit", async e => {
      e.preventDefault(); const amt = num(e.target.amount.value); if (amt <= 0) return alertErr(new Error("Enter a payment amount greater than zero."));
      busy(true);
      try {
        await api.insert("payments", { document_id: id, amount: amt, payment_date: e.target.payment_date.value || today(), reference: e.target.reference.value.trim() });
        if (doc.invoice_status === "Draft") await api.update("documents", id, { invoice_status: "Sent" });
        flash("Payment recorded."); route();
      } catch (err) { alertErr(err); } finally { busy(false); }
    });
    $$("[data-del-payment]").forEach(b => b.addEventListener("click", async () => { if (!confirm("Remove this payment?")) return; await api.remove("payments", Number(b.dataset.delPayment)); flash("Payment removed."); route(); }));
    const cb = $("#cancelInvBtn");
    if (cb) cb.addEventListener("click", async () => {
      if (!confirm(`Cancel ${doc.number}? It stays in the records as Cancelled and counts as zero. This cannot be undone.`)) return;
      try { await api.update("documents", id, { invoice_status: "Cancelled", updated_at: nowIso() }); flash(`${doc.number} cancelled.`); route(); } catch (err) { alertErr(err); }
    });
    const db = $("#delDocBtn");
    if (db) db.addEventListener("click", async () => {
      if ((await api.where("payments", "document_id", id)).length) return alertErr(new Error("This invoice has recorded payments and cannot be deleted."));
      if (!confirm(`Delete ${doc.number}? This cannot be undone.`)) return;
      busy(true);
      try {
        for (const x of await api.where("documents", "source_document_id", id)) await api.update("documents", x.id, { source_document_id: null });
        await api.removeWhere("document_items", "document_id", id);
        await api.remove("documents", id);
        if (doc.pdf_path) await api.deletePdf(doc.pdf_path);
        flash(`${doc.number} deleted.`); go(OFFER.includes(doc.doc_type) ? "#/documents?view=offers" : "#/documents?view=invoices");
      } catch (err) { alertErr(err); } finally { busy(false); }
    });
  }

  // ------------------------------------------------------------------ Settings
  const SETTING_FIELDS = ["company_name", "company_address", "company_phone", "company_email", "company_website", "company_tax_id", "footer_email", "bank_details",
    "currency_code", "currency_suffix", "currency_words", "currency_subunit_words", "proposal_prefix", "next_proposal_number", "quotation_prefix", "next_quotation_number",
    "invoice_prefix", "next_invoice_number", "fy_start_month", "payment_terms_days", "default_proposal_note", "default_invoice_note"];
  async function settingsPage() {
    const progs = await api.all("programmes", "name"), editId = Number(qs().edit) || null;
    const edit = progs.find(p => p.id === editId) || {};
    const inp = (k, label, type = "text") => `<label>${label}<input type="${type}" name="${k}" value="${esc(S[k])}"></label>`;
    const ta = (k, label, rows = 3) => `<label class="span-2">${label}<textarea name="${k}" rows="${rows}">${esc(S[k])}</textarea></label>`;
    return `<div class="page-head"><h1>Settings</h1></div>
    <form id="settingsForm">
    <section class="card form-grid"><h2 class="span-2">Company details (printed on every PDF)</h2>
      ${inp("company_name", "Company name")}${inp("company_phone", "Phone")}${ta("company_address", "Address (one line per row)")}${inp("company_email", "Email")}${inp("company_website", "Website")}
      ${inp("company_tax_id", "Tax / registration line (optional)")}${inp("footer_email", "Footer email")}${ta("bank_details", "Bank details printed on invoices (optional)")}</section>
    <section class="card form-grid"><h2 class="span-2">Currency</h2>${inp("currency_code", "Currency code (e.g. QAR)")}${inp("currency_suffix", "Amount suffix (e.g. QR)")}
      ${inp("currency_words", "Currency in words")}${inp("currency_subunit_words", "Sub-unit in words")}</section>
    <section class="card form-grid"><h2 class="span-2">Numbering and defaults</h2>
      ${inp("proposal_prefix", "Proposal prefix")}${inp("next_proposal_number", "Next proposal number", "number")}${inp("quotation_prefix", "Quotation prefix")}${inp("next_quotation_number", "Next quotation number", "number")}
      ${inp("invoice_prefix", "Invoice prefix")}${inp("next_invoice_number", "Next invoice number", "number")}${inp("fy_start_month", "Financial year starts in month (1–12)", "number")}${inp("payment_terms_days", "Invoice payment terms (days)", "number")}
      ${ta("default_proposal_note", "Default note on proposals and quotations")}${ta("default_invoice_note", "Default note on invoices", 2)}</section>
    <section class="card form-grid"><h2 class="span-2">Quotation PDF</h2>${inp("qfc_number", "QFC number (company licence, same on every quotation)")}${inp("quote_signature", "Signed as (under Best Regards)")}
      ${inp("quote_footer_line", "Footer line")}${inp("quote_footer_website", "Footer website")}</section>
    <div class="form-actions"><button class="btn btn-primary">Save settings</button></div></form>
    <section class="card" id="programmes"><h2>Training programmes</h2>
      <form class="form-grid" id="progForm"><input type="hidden" name="id" value="${edit.id || ""}">
        <label>Programme name<input name="name" required value="${esc(edit.name)}"></label><label>Default description on documents<input name="description" value="${esc(edit.description)}"></label>
        <div class="span-2 form-actions"><button class="btn">${edit.id ? "Save programme" : "Add programme"}</button>${edit.id ? `<a class="btn btn-link" href="#/settings">Cancel</a>` : ""}</div></form>
      <table class="table"><thead><tr><th>Programme</th><th>Default description</th><th></th></tr></thead><tbody>
      ${progs.map(p => `<tr><td><b>${esc(p.name)}</b></td><td class="muted">${esc(p.description)}</td><td class="row-actions"><a href="#/settings?edit=${p.id}">Edit</a></td></tr>`).join("")}</tbody></table></section>
    <section class="card"><h2>Backup</h2><p class="muted">Download all customers, documents and payments as a file.</p><button class="btn" id="exportBtn">Export all data</button>
      ${api.mode === "demo" ? ` <button class="btn btn-danger" id="resetDemo">Erase demo data</button>` : ""}</section>`;
  }
  function bindSettings() {
    const f = $("#settingsForm");
    f.addEventListener("submit", async e => {
      e.preventDefault(); busy(true);
      try { await api.saveSettings(Object.fromEntries(SETTING_FIELDS.map(k => [k, (f[k].value || "").trim()]))); S = await api.settings(); flash("Settings saved."); route(); }
      catch (err) { alertErr(err); } finally { busy(false); }
    });
    $("#progForm").addEventListener("submit", async e => {
      e.preventDefault(); const id = Number(e.target.id.value) || null, name = e.target.name.value.trim(), description = e.target.description.value.trim() || name;
      if (!name) return;
      try {
        if (id) await api.update("programmes", id, { name, description }); else await api.insert("programmes", { name, description, category: "Other" });
        flash("Programme saved."); go("#/settings");
      } catch (err) { alertErr(/duplicate|unique/i.test(err.message) ? new Error("A programme with this name already exists.") : err); }
    });
    const pw = $("#pwForm"); if (pw) pw.addEventListener("submit", async e => { e.preventDefault(); try { await api.updatePassword(e.target.pw.value); flash("Password changed."); route(); } catch (err) { alertErr(err); } });
    $("#exportBtn").addEventListener("click", async () => {
      const out = {}; for (const t of ["customers", "programmes", "documents", "document_items", "payments"]) out[t] = await api.all(t);
      out.settings = S; download(new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }), `b2b_tracker_export_${today()}.json`);
    });
    const rd = $("#resetDemo"); if (rd) rd.addEventListener("click", () => { if (confirm("Erase all demo data in this browser?")) { api.resetDemo(); location.reload(); } });
    if (qs().edit) $("#programmes").scrollIntoView();
  }

  // ------------------------------------------------------------------ global events
  document.addEventListener("click", async e => {
    const dl = e.target.closest("[data-download]");
    if (dl) { e.preventDefault(); busy(true); try { const { blob, doc } = await pdfBlobFor(Number(dl.dataset.download)); download(blob, pdfName(doc.number)); } catch (err) { alertErr(err); } finally { busy(false); } }
  });
  document.addEventListener("submit", e => {
    const f = e.target.closest("form[data-filter]"); if (!f) return;
    e.preventDefault();
    const p = new URLSearchParams(); new FormData(f).forEach((v, k) => { if (v) p.set(k, v); });
    go(`#/${f.dataset.filter}${p.toString() ? "?" + p : ""}`);
  });

  // ------------------------------------------------------------------ router
  const ROUTES = [
    [/^\/?$/, dashboard], [/^\/customers$/, customersPage], [/^\/customers\/new$/, () => customerForm(null), () => bindCustomerForm(null)],
    [/^\/customers\/(\d+)\/edit$/, m => customerForm(+m[1]), m => bindCustomerForm(+m[1])], [/^\/customers\/(\d+)$/, m => customerView(+m[1])],
    [/^\/documents$/, documentsPage, bindDocumentsPage], [/^\/documents\/new$/, () => documentForm(null), bindDocumentForm],
    [/^\/documents\/(\d+)\/edit$/, m => documentForm(+m[1]), bindDocumentForm], [/^\/documents\/(\d+)$/, m => documentView(+m[1]), m => bindDocumentView(+m[1])],
    [/^\/settings$/, settingsPage, bindSettings]
  ];
  function navKey(path) {
    if (path.startsWith("/documents")) {
      const v = qs().view, t = qs().type;
      if (v === "invoices" || t === "invoice") return "invoices";
      return "offers";
    }
    return path.split("/")[1] || "dashboard";
  }
  let routing = 0;
  async function route() {
    const my = ++routing, startHash = location.hash;
    const path = location.hash.replace(/^#/, "").split("?")[0] || "/";
    const key = navKey(path);
    const nb = $(".top-actions .btn-primary"); if (nb) nb.href = key === "invoices" ? "#/documents/new?type=invoice" : "#/documents/new";
    $$(".topbar nav a").forEach(a => a.classList.toggle("active", a.dataset.nav === key));
    for (const [re, render, bind] of ROUTES) {
      const m = path.match(re); if (!m) continue;
      try {
        view().innerHTML = `<div class="loading">Loading…</div>`;
        const html = await render(m);
        if (my !== routing || location.hash !== startHash) return;
        view().innerHTML = html; showFlash();
        if (bind) await bind(m);
      } catch (err) { console.error(err); view().innerHTML = `<div class="alert alert-danger">${esc(err.message || err)}</div>`; }
      window.scrollTo(0, 0);
      return;
    }
    view().innerHTML = notFound();
  }

  // ------------------------------------------------------------------ login / boot
  function loginScreen(msg) {
    document.body.classList.add("login-body");
    $("#app").hidden = true; const box = $("#login"); box.hidden = false;
    box.innerHTML = `<div class="login-card card"><div class="brand login-brand"><img src="assets/logo.png" alt="Team Academy"><span class="divider"></span><span class="app-name">B2B Tracker</span></div>
      ${msg ? `<div class="alert alert-danger">${esc(msg)}</div>` : ""}
      <form class="stack" id="loginForm"><label>Email<input type="email" name="email" autocomplete="username" required autofocus></label>
      <label>Password<input type="password" name="password" autocomplete="current-password" required></label><button class="btn btn-primary btn-block">Sign in</button>
      <a href="#" id="forgot" class="muted small">Forgot password?</a></form></div>`;
    $("#loginForm").addEventListener("submit", async e => {
      e.preventDefault(); busy(true);
      try { await api.signIn(e.target.email.value.trim(), e.target.password.value); boot(); }
      catch (err) { loginScreen(err.message === "Invalid login credentials" ? "Incorrect email or password." : /fetch/i.test(err.message) ? "Could not reach Supabase. Check the URL and key in js/config.js and your internet connection." : err.message); }
      finally { busy(false); }
    });
    $("#forgot").addEventListener("click", async e => {
      e.preventDefault(); const em = $("#loginForm").email.value.trim();
      if (!em) return loginScreen("Enter your email first, then click “Forgot password?”.");
      try { await api.resetPassword(em); loginScreen(); $("#login .login-card").insertAdjacentHTML("afterbegin", `<div class="alert alert-success">Password reset email sent to ${esc(em)}.</div>`); } catch (err) { loginScreen(err.message); }
    });
  }
  async function boot() {
    let session;
    try { session = await api.session(); if (!session) return loginScreen(); S = await api.settings(); }
    catch (err) {
      document.body.classList.add("login-body"); $("#app").hidden = true; const box = $("#login"); box.hidden = false;
      return box.innerHTML = `<div class="login-card card"><div class="brand login-brand"><img src="assets/logo.png" alt="Team Academy"><span class="divider"></span><span class="app-name">B2B Tracker</span></div>
        <div class="alert alert-danger">Could not reach the database. Check the URL and key in js/config.js and your internet connection.<br><small>${esc(err.message)}</small></div></div>`;
    }
    document.body.classList.remove("login-body");
    $("#login").hidden = true; $("#app").hidden = false;
    $("#demoBanner").hidden = api.mode !== "demo";
    $("#signOut").hidden = true;
    $("#footName").textContent = S.company_name || "";
    route();
  }
  window.addEventListener("hashchange", route);
  $("#signOut").addEventListener("click", async e => { e.preventDefault(); await api.signOut(); loginScreen(); });
  api.onAuth(event => { if (event === "PASSWORD_RECOVERY") { location.hash = "#/settings"; flash("Choose a new password below.", "info"); } });
  boot();
})();
