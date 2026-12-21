/* Commercial Proposal / Invoice PDF, drawn with jsPDF to follow Team Academy's reference layout. */
(function () {
  const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve",
    "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  function under1000(n) {
    const w = [];
    if (n >= 100) { w.push(ONES[Math.floor(n / 100)] + " Hundred"); n %= 100; }
    if (n >= 20) w.push(TENS[Math.floor(n / 10)] + (n % 10 ? "-" + ONES[n % 10] : ""));
    else if (n > 0) w.push(ONES[n]);
    return w.join(" ");
  }
  function intWords(n) {
    if (n === 0) return "Zero";
    const parts = [];
    [[1e9, "Billion"], [1e6, "Million"], [1e3, "Thousand"], [1, ""]].forEach(([v, name]) => {
      if (n >= v) { const c = Math.floor(n / v); n %= v; parts.push((under1000(c) + (name ? " " + name : "")).trim()); }
    });
    return parts.join(" ");
  }
  function amountInWords(amount, words = "Qatar Riyals", sub = "Dirhams") {
    const a = Math.round((Number(amount) || 0) * 100) / 100;
    const whole = Math.floor(a), frac = Math.round((a - whole) * 100);
    return `${intWords(whole)} ${words}` + (frac ? ` and ${intWords(frac)} ${sub}` : "");
  }
  const money = v => (Math.round((Number(v) || 0) * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dmy = d => { if (!d) return ""; const [y, m, dd] = String(d).slice(0, 10).split("-"); return `${dd}/${m}/${y}`; };
  const lines = t => String(t || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  // jsPDF's built-in Helvetica is WinAnsi: map characters it cannot draw.
  const clean = s => String(s || "").replace(/[–—]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x00-\xFF]/g, "");

  const logoCache = {};
  async function loadLogo(src = "assets/pdf-logo.png") {
    if (logoCache[src]) return logoCache[src];
    const img = new Image(); img.src = src;
    await img.decode();
    const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext("2d").drawImage(img, 0, 0);
    logoCache[src] = { data: c.toDataURL("image/png"), w: img.naturalWidth, h: img.naturalHeight };
    return logoCache[src];
  }

  async function build(doc, items, s) {
    if (doc.doc_type === "quotation") return buildQuotation(doc, items, s);
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ unit: "pt", format: "a4" });
    const W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight();
    const L = 51, R = W - 51, CW = R - L;
    const BOTTOM = H - 92;
    const title = { proposal: "COMMERCIAL PROPOSAL", quotation: "QUOTATION", invoice: "INVOICE" }[doc.doc_type] || "INVOICE";
    const suffix = s.currency_suffix || "QR";
    pdf.setProperties({ title: `${{ proposal: "Commercial Proposal", quotation: "Quotation", invoice: "Invoice" }[doc.doc_type] || "Invoice"} ${doc.number}`, author: s.company_name || "" });

    const font = (size, bold = false, color = [0, 0, 0]) => { pdf.setFont("helvetica", bold ? "bold" : "normal"); pdf.setFontSize(size); pdf.setTextColor(...color); };
    const BLUE = [31, 79, 224], DATEBLUE = [42, 127, 212], RED = [224, 0, 0], GREY = [85, 85, 85];
    const LH = 13.8;
    let y = 30;

    // Logo
    try {
      const logo = await loadLogo();
      const lw = 128, lh = lw * logo.h / logo.w;
      pdf.addImage(logo.data, "PNG", (W - lw) / 2, y, lw, lh);
      y += lh + 16;
    } catch (e) { y += 30; }

    // Company block (left)
    let ly = y + 8;
    font(9.5);
    const leftLine = (label, value, color) => {
      pdf.setTextColor(0, 0, 0); pdf.text(clean(label), L, ly);
      if (value) { const x = L + pdf.getTextWidth(clean(label)); pdf.setTextColor(...color); pdf.text(clean(value), x, ly); }
      ly += LH;
    };
    leftLine(s.company_name || "");
    lines(s.company_address).forEach(l => leftLine(l));
    if (s.company_phone) leftLine("Phone: " + s.company_phone);
    if (s.company_email) leftLine("Email:    ", s.company_email, BLUE);
    if (s.company_website) leftLine("Website :", s.company_website, BLUE);
    if (s.company_tax_id) leftLine(s.company_tax_id);

    // Customer block (right aligned)
    let ry = y + 8 + 11;
    const right = (t, color = [0, 0, 0], underline = false) => {
      t = clean(t); pdf.setTextColor(...color); pdf.text(t, R, ry, { align: "right" });
      if (underline) { const w = pdf.getTextWidth(t); pdf.setDrawColor(...color); pdf.setLineWidth(0.5); pdf.line(R - w, ry + 1.5, R, ry + 1.5); }
      ry += LH;
    };
    font(9.5);
    right(doc.cust_company || "");
    if (doc.cust_contact) right(doc.cust_contact);
    if (doc.cust_email) right(doc.cust_email, [0, 0, 238], true);
    if (doc.cust_phone) right(doc.cust_phone);
    if (doc.cust_gstin) right("GSTIN: " + doc.cust_gstin);
    lines(doc.cust_address).forEach(l => right(l));
    y = Math.max(ly, ry) + 14;

    // Title, red on yellow highlight
    font(9.5, true, RED);
    const tw = pdf.getTextWidth(title);
    pdf.setFillColor(255, 255, 0); pdf.rect((W - tw) / 2 - 1, y - 9, tw + 2, 12, "F");
    pdf.text(title, W / 2, y, { align: "center" });
    // Paid stamp beside the INVOICE header
    const paidAmt = Math.round((Number(doc.paid_amount) || 0) * 100) / 100, totalAmt = Math.round((Number(doc.total) || 0) * 100) / 100;
    const payState = doc.doc_type !== "invoice" || paidAmt <= 0 ? "" : paidAmt >= totalAmt - 0.005 ? "full" : "part";
    if (payState) {
      const label = payState === "full" ? "FULLY PAID" : "PARTLY PAID", col = payState === "full" ? [0, 128, 60] : [214, 110, 0];
      font(9.5, true, col); const sw = pdf.getTextWidth(label), sx = W / 2 + tw / 2 + 60;
      pdf.setDrawColor(...col); pdf.setLineWidth(1.2); pdf.roundedRect(sx - 6, y - 11, sw + 12, 16, 2, 2, "S");
      pdf.text(label, sx, y);
    }
    y += 26;

    // Date / number
    font(9.5, true, DATEBLUE); pdf.text("Date:", L, y); y += LH;
    font(9.5); pdf.text(dmy(doc.doc_date), L, y); y += LH;
    y += 16;

    // Items table
    const cDesc = CW * 0.57, cQty = CW * 0.11, cUnit = CW * 0.13;
    const xQty = L + cDesc + cQty / 2, xUnit = L + cDesc + cQty + cUnit / 2;
    const header = () => {
      font(9.5);
      pdf.text("Description", L, y); pdf.text("Quantity", xQty, y, { align: "center" });
      pdf.text("Unit Price", xUnit, y, { align: "center" }); pdf.text("Amount", R, y, { align: "right" });
      pdf.setDrawColor(68, 68, 68); pdf.setLineWidth(0.6); pdf.line(L, y + 7, R, y + 7);
      y += 22;
    };
    const ensure = h => { if (y + h > BOTTOM) { pdf.addPage(); y = 60; return true; } return false; };
    header();
    items.forEach(it => {
      font(9.5);
      let dl = [];
      lines(it.description).forEach(l => dl.push(...pdf.splitTextToSize(clean(l), cDesc - 10)));
      lines(it.sub_note).forEach(l => dl.push(...pdf.splitTextToSize(clean(l), cDesc - 10)));
      if (!dl.length) dl = [""];
      const rh = dl.length * 12.5 + 14;
      if (ensure(rh)) header();
      font(9.5);
      dl.forEach((l, i) => pdf.text(l, L, y + i * 12.5));
      pdf.text(money(it.quantity), xQty, y, { align: "center" });
      pdf.text(money(it.unit_price), xUnit, y, { align: "center" });
      pdf.text(`${money(it.amount)} ${suffix}`, R, y, { align: "right" });
      y += rh;
    });

    // Totals
    const disc = Number(doc.discount_amount) || 0;
    const rowsT = [];
    if (disc > 0) {
      rowsT.push(["Sub Total", `${money(doc.subtotal)} ${suffix}`, false]);
      rowsT.push([`Discount${doc.discount_type === "percent" ? ` (${Number(doc.discount_value)}%)` : ""}`, `- ${money(disc)} ${suffix}`, false]);
    }
    const main = payState === "full" ? [["Paid", `${money(doc.total)} ${suffix}`, true]]
      : payState === "part" ? [["Amount Due", `${money(Math.max(totalAmt - paidAmt, 0))} ${suffix}`, true]]
      : [["Total Amount", `${money(doc.total)} ${suffix}`, true]];
    if (payState === "part") rowsT.push(["Total Amount", `${money(doc.total)} ${suffix}`, false], ["Paid", `${money(paidAmt)} ${suffix}`, false]);
    ensure((rowsT.length + main.length) * 26 + 40);
    const amtL = R - CW * 0.19;
    const row = ([label, val, bold]) => {
      font(9.5, bold); pdf.text(label, L + cDesc / 2, y, { align: "center" }); pdf.text("-", xQty, y, { align: "center" });
      font(bold ? 11.5 : 9.5, bold); pdf.text(val, R, y, { align: "right" });
    };
    y += 2;
    if (rowsT.length) { y += 14; rowsT.forEach(r => { row(r); y += 22; }); y -= 8; }
    // line above the final amount(s), then the amount(s), then the line below
    pdf.setDrawColor(0, 0, 0); pdf.setLineWidth(0.8); pdf.line(amtL, y, R, y);
    y += 22;
    main.forEach((r, i) => { row(r); y += i === main.length - 1 ? 12 : 22; });
    pdf.setLineWidth(1.2); pdf.line(amtL, y, R, y);
    y += 30;

    // Notes
    const notes = lines(doc.notes);
    if (notes.length) {
      font(9.5);
      const wrapped = notes.map(n => pdf.splitTextToSize(clean(n), CW));
      const h = 22 + wrapped.reduce((a, w) => a + w.length * 13 + 6, 0);
      ensure(Math.min(h, 200));
      font(9.5, true); pdf.text("Note:", L, y); y += 18;
      font(9.5);
      wrapped.forEach(w => { ensure(w.length * 13 + 6); w.forEach(l => { pdf.text(l, L, y); y += 13; }); y += 6; });
      y += 20;
    } else {
      y += 50;
    }

    // Payment communication + amount in words
    ensure(40);
    font(9.5); const pc = "Payment Communication: "; pdf.text(pc, L, y); const pcw = pdf.getTextWidth(pc);
    font(9.5, true); pdf.text(clean(doc.number), L + pcw, y);
    font(9.5); pdf.text("Total amount in words:", R, y, { align: "right" });
    font(7.5, false, GREY);
    pdf.splitTextToSize(amountInWords(doc.total, s.currency_words, s.currency_subunit_words), CW * 0.55)
      .forEach((l, i) => pdf.text(l, R, y + 14 + i * 10, { align: "right" }));
    y += 40;

    if (doc.doc_type === "invoice" && lines(s.bank_details).length) {
      const bl = lines(s.bank_details);
      ensure(20 + bl.length * 12);
      font(9.5, true); pdf.text("Bank Details:", L, y); y += 14;
      font(8.5); bl.forEach(l => { pdf.text(clean(l), L, y); y += 12; });
    }

    // Footer on every page
    const n = pdf.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      pdf.setPage(i);
      font(9); pdf.text(clean(s.footer_email || ""), W / 2, H - 62, { align: "center" });
      font(9, false, GREY); pdf.text(`Page ${i} / ${n}`, W / 2, H - 48, { align: "center" });
    }
    return pdf;
  }

  // ------------------------------------------------------------------ Quotation (letter style)
  const longDate = d => { if (!d) return ""; const [y, m, dd] = String(d).slice(0, 10).split("-").map(Number);
    return `${String(dd).padStart(2, "0")} ${["January","February","March","April","May","June","July","August","September","October","November","December"][m - 1]} ${y}`; };
  function quoteDefaults(doc, items) {
    const first = (lines((items[0] || {}).description)[0] || "training program").replace(/\s+for a group.*$/i, "");
    const x = doc.extra || {};
    return {
      subject: x.subject || `Quotation for ${first}`,
      greeting: x.greeting || `Dear ${doc.cust_contact ? doc.cust_contact : "Sir/Madam"},`,
      intro: x.intro || `Thank you for your interest. Please find below our quotation for the ${first} for your team.`,
      closing: x.closing || `We look forward to the opportunity to work with ${doc.cust_company || "you"}.`,
      details: [["Duration", x.duration], ["Training Dates", x.dates], ["Time", x.time], ["Training Mode", x.mode]].filter(r => (r[1] || "").trim())
    };
  }
  async function buildQuotation(doc, items, s) {
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ unit: "pt", format: "a4" });
    const W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight();
    const L = 72, R = W - 72, CW = R - L, BOTTOM = H - 120;
    const NAVY = [16, 58, 110], TEXT = [30, 30, 30], SHADE = [220, 228, 238];
    const suffix = s.currency_suffix || "QR";
    const q = quoteDefaults(doc, items);
    pdf.setProperties({ title: `Quotation ${doc.number}`, author: s.company_name || "" });
    const font = (size, style = "normal", color = TEXT) => { pdf.setFont("helvetica", style); pdf.setFontSize(size); pdf.setTextColor(...color); };
    const ensure = h => { if (y + h > BOTTOM) { pdf.addPage(); y = 70; return true; } return false; };
    let y = 62;

    // Letterhead: logo, Arabic name, QFC number, rule
    try {
      const lg = await loadLogo("assets/pdf-logo.png"), lw = 230, lh = lw * lg.h / lg.w;
      pdf.addImage(lg.data, "PNG", (W - lw) / 2, y, lw, lh); y += lh + 1;
      const ar = await loadLogo("assets/pdf-logo-ar.png"), aw = 128, ah = aw * ar.h / ar.w;
      pdf.addImage(ar.data, "PNG", (W - aw) / 2 - 12, y, aw, ah); y += ah + 10;
    } catch (e) { y += 60; }
    if (s.qfc_number) { font(6.5, "bold", [60, 80, 110]); pdf.text(clean(`QFC NUMBER :  ${s.qfc_number}`), W / 2 - 12, y, { align: "center" }); }
    y += 12;
    pdf.setDrawColor(...NAVY); pdf.setLineWidth(2.2); pdf.line(L + 4, y, R - 4, y);
    y += 40;
    font(12.5, "bold", NAVY); pdf.text("QUOTATION", W / 2, y, { align: "center" });
    y += 40;

    // Date / number (left) and Prepared for (right)
    const RX = L + CW * 0.52, LH = 13;
    let ly = y, ry = y;
    const lab = (label, value, x, yy) => { font(8.5, "bold", NAVY); pdf.text(label, x, yy); const lw = pdf.getTextWidth(label); font(8.5); pdf.text(clean(value), x + lw + 3, yy); };
    lab("Date:", longDate(doc.doc_date), L, ly); ly += LH;
    lab("Quotation No:", doc.number || "", L, ly); ly += LH;
    font(8.5, "bold", NAVY); pdf.text("Prepared for:", RX, ry); ry += LH;
    font(8.5);
    const rline = t => { pdf.splitTextToSize(clean(t), R - RX).forEach(l => { pdf.text(l, RX, ry); ry += LH; }); };
    if (doc.cust_company) rline(doc.cust_company);
    if (doc.cust_contact) rline(`Attn: ${doc.cust_contact}`);
    if (doc.cust_email) rline(`Email: ${doc.cust_email}`);
    if (doc.cust_phone) rline(`Mobile: ${doc.cust_phone}`);
    lines(doc.cust_address).forEach(rline);
    y = Math.max(ly, ry) + 26;

    // Subject, greeting, intro
    font(8.5, "bold"); pdf.text("Subject:", L, y); const sw = pdf.getTextWidth("Subject:"); font(8.5);
    pdf.splitTextToSize(clean(q.subject), CW - 40).forEach((l, i) => pdf.text(l, L + sw + 3, y + i * LH));
    y += pdf.splitTextToSize(clean(q.subject), CW - 40).length * LH + 6;
    font(8.5); pdf.text(clean(q.greeting), L, y); y += LH + 6;
    lines(q.intro).forEach(par => { pdf.splitTextToSize(clean(par), CW).forEach(l => { pdf.text(l, L, y); y += LH; }); });
    y += 18;

    // Items table with navy header
    const cDesc = CW * 0.52, cQty = CW * 0.12, cUnit = CW * 0.18;
    const xQty = L + cDesc + cQty / 2, xUnit = L + cDesc + cQty + cUnit / 2;
    const header = () => {
      pdf.setFillColor(...NAVY); pdf.rect(L, y, CW, 18, "F");
      font(6.8, "bold", [255, 255, 255]); const ty = y + 11.5;
      pdf.text("Description", L + 5, ty); pdf.text("Quantity", xQty, ty, { align: "center" });
      pdf.text("Unit Price", xUnit, ty, { align: "center" }); pdf.text("Amount", R - 5, ty, { align: "right" });
      y += 18 + 15;
    };
    header();
    items.forEach(it => {
      font(8.5);
      let dl = [];
      lines(it.description).forEach(l => dl.push(...pdf.splitTextToSize(clean(l), cDesc - 14)));
      lines(it.sub_note).forEach(l => dl.push(...pdf.splitTextToSize(clean(l), cDesc - 14)));
      if (!dl.length) dl = [""];
      const rh = dl.length * 13 + 12;
      if (ensure(rh)) header();
      font(8.5);
      dl.forEach((l, i) => pdf.text(l, L + 5, y + i * 13));
      const my = y + (dl.length - 1) * 6.5;
      pdf.text(String(Number(it.quantity) % 1 ? money(it.quantity) : Number(it.quantity)), xQty, my, { align: "center" });
      pdf.text(`${money(it.unit_price)} ${suffix}`, xUnit, my, { align: "center" });
      pdf.text(`${money(it.amount)} ${suffix}`, R - 5, my, { align: "right" });
      y += rh;
    });

    // Training details (optional)
    if (q.details.length) {
      ensure(20 + q.details.length * 15);
      font(8.5, "bold", NAVY); pdf.text("Training Details", L + 5, y); y += 15;
      q.details.forEach(([k, v]) => {
        font(8.5, "bold", NAVY); pdf.text(k, L + 5, y);
        font(8.5); const vl = pdf.splitTextToSize(clean(v), CW - 115); vl.forEach((l, i) => pdf.text(l, L + 110, y + i * 13));
        y += vl.length * 13 + 2;
      });
      y += 2;
    }

    // Totals
    const disc = Number(doc.discount_amount) || 0;
    ensure(disc > 0 ? 60 : 24);
    if (disc > 0) {
      font(8.5); pdf.text("Sub Total", L + CW * 0.5, y + 4, { align: "center" }); pdf.text(`${money(doc.subtotal)} ${suffix}`, R - 5, y + 4, { align: "right" }); y += 16;
      pdf.text(`Discount${doc.discount_type === "percent" ? ` (${Number(doc.discount_value)}%)` : ""}`, L + CW * 0.5, y + 4, { align: "center" });
      pdf.text(`- ${money(disc)} ${suffix}`, R - 5, y + 4, { align: "right" }); y += 12;
    }
    pdf.setFillColor(...SHADE); pdf.rect(L, y - 4, CW, 22, "F");
    font(7.2, "bold", NAVY); pdf.text("TOTAL AMOUNT", L + CW * 0.5, y + 10, { align: "center" });
    font(8.5, "bold", NAVY); pdf.text(`${money(doc.total)} ${suffix}`, R - 5, y + 10, { align: "right" });
    y += 40;

    // Note (optional)
    const notes = lines(doc.notes);
    if (notes.length) {
      ensure(30);
      font(8.5, "bold"); pdf.text("Note:", L, y); y += 14;
      font(8.5); notes.forEach(n => pdf.splitTextToSize(clean(n), CW).forEach(l => { ensure(14); pdf.text(l, L, y); y += 13; }));
      y += 12;
    }

    // Closing and signature
    ensure(70);
    font(8.5, "italic"); lines(q.closing).forEach(par => pdf.splitTextToSize(clean(par), CW).forEach(l => { pdf.text(l, L, y); y += 13; }));
    y += 32;
    font(8.5, "bold"); pdf.text("Best Regards,", L, y); y += 18;
    font(8.5, "bold", NAVY); pdf.text(clean(s.quote_signature || "Team Academy"), L, y);

    // Footer on every page
    const n = pdf.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      pdf.setPage(i);
      font(12, "normal", NAVY);
      const fl = clean(s.quote_footer_line || ""), cs = 1.2, fw = pdf.getTextWidth(fl) + cs * Math.max(fl.length - 1, 0);
      pdf.setCharSpace(cs); pdf.text(fl, (W - fw) / 2, H - 92); pdf.setCharSpace(0);
      font(17, "bold", NAVY); pdf.text(clean(s.quote_footer_website || ""), W / 2, H - 56, { align: "center" });
      if (n > 1) { font(7, "normal", [120, 120, 120]); pdf.text(`Page ${i} / ${n}`, W / 2, H - 38, { align: "center" }); }
    }
    return pdf;
  }

  window.B2BPdf = { build, amountInWords, money, dmy };
})();
