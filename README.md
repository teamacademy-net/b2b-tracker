# B2B Tracker · Team Academy (GitHub Pages + Supabase)

Browser app for Team Academy's OPS team: B2B customers, Commercial Proposals, Quotations and Invoices (PDF),
simple status tracking and invoice payments. Free to run: static pages on GitHub Pages,
data and saved PDFs on Supabase.

**Setup:** follow [SETUP.md](SETUP.md). With an empty `js/config.js` the app runs in demo mode (browser-only data).

| Path | What it is |
| --- | --- |
| `index.html` | The app shell |
| `js/app.js` | Screens and business logic (numbering, statuses, convert to invoice, payments) |
| `js/pdf.js` | Proposal / quotation / invoice PDF layout and amount in words |
| `js/api.js` | Data layer (Supabase, or demo mode in the browser) |
| `js/config.js` | **Your Supabase URL and anon key go here** |
| `js/catalogue.js` | Starting programme list used by demo mode |
| `supabase/schema.sql` | Run once in Supabase: tables, security rules, programme list, default settings |
| `vendor/` | supabase-js 2.120.1 and jsPDF 2.5.2 (bundled, no CDN needed) |
| `assets/logo.png` | Team Academy logo (header and PDFs) |

Open portal: there is no login. Anyone with the link has full access, so share it only with the team.
Document numbers (`PRO/26-27/0112`, `QT/26-27/0001`, `INV/26-27/0113`) are allocated by the database, separately for proposals, quotations and invoices.

Statuses: proposals and quotations are Draft, Sent, Accepted or Lost (Accepted means a confirmed commitment and shows *Convert to invoice*). Invoices are Draft or Sent; Partially Paid, Paid and Overdue (after the due date) are set automatically.
