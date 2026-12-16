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

  let logoCache = null;
  async function loadLogo(src = "assets/logo.png") {
    if (logoCache) return logoCache;
    const img = new Image(); img.src = src;
    await img.decode();
    const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext("2d").drawImage(img, 0, 0);
    logoCache = { data: c.toDataURL("image/png"), w: img.naturalWidth, h: img.naturalHeight };
    return logoCache;
  }

  async function build(doc, items, s) {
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
      const lw = 147, lh = lw * logo.h / logo.w;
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
    y += 26;

    // Date / number
    font(9.5, true, DATEBLUE); pdf.text("Date:", L, y); y += LH;
    font(9.5); pdf.text(dmy(doc.doc_date), L, y); y += LH;
    if (doc.doc_type === "invoice") {
      y += 3;
      let x = L;
      font(9.5, true, DATEBLUE); pdf.text("Invoice No: ", x, y); x += pdf.getTextWidth("Invoice No: ");
      font(9.5); pdf.text(clean(doc.number), x, y); x += pdf.getTextWidth(clean(doc.number)) + 18;
      if (doc.due_date) {
        font(9.5, true, DATEBLUE); pdf.text("Due Date: ", x, y); x += pdf.getTextWidth("Due Date: ");
        font(9.5); pdf.text(dmy(doc.due_date), x, y);
      }
      y += LH;
    }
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
    rowsT.push(["Total Amount", `${money(doc.total)} ${suffix}`, true]);
    ensure(rowsT.length * 28 + 30);
    const amtL = R - CW * 0.19;
    y += 2;
    pdf.setDrawColor(0, 0, 0); pdf.setLineWidth(0.8); pdf.line(amtL, y, R, y);
    y += 22;
    rowsT.forEach(([label, val, bold]) => {
      font(9.5, bold); pdf.text(label, L + cDesc / 2, y, { align: "center" }); pdf.text("-", xQty, y, { align: "center" });
      font(bold ? 11.5 : 9.5, bold); pdf.text(val, R, y, { align: "right" });
      y += bold ? 12 : 26;
    });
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

  window.B2BPdf = { build, amountInWords, money, dmy };
})();
