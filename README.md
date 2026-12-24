# Bookworm AI Founding Readers

Mobile-first Bookworm AI beta landing page and two-step Founding Readers application (name and email, then four pick-list questions, including where they heard about us). The site uses the supplied Bookworm artwork and QR code image. Form answers are sent to a same-origin Vercel function and stored in a Google Sheet. Partial answers are also kept in the browser so applicants can resume after a refresh.

## Google Sheets setup

1. Create a Google Cloud service account and enable the Google Sheets API for its project.
2. Use the spreadsheet you provided. Its ID is prefilled in `.env.example` as `1EcG7o3WW81JJM0tnWVglsh5pnizZDF0oTGfbP-PE8Sg`.
3. Share the spreadsheet with the service account email as **Editor**.
4. Add these private environment variables in Vercel Project Settings, under Environment Variables:
   - `GOOGLE_SHEETS_CLIENT_EMAIL`: service account email.
   - `GOOGLE_SHEETS_PRIVATE_KEY`: private key from the service account JSON. Paste the full key; Vercel can preserve the newlines. Literal `\n` separators are also supported.
   - `GOOGLE_SHEETS_SPREADSHEET_ID`: spreadsheet ID.
   - `SITE_ORIGIN` (optional): your custom domain, such as `https://join.example.com`. Use the origin only, without a path. Separate several domains with commas. The function always allows the project's own Vercel URLs, so this is needed only for a custom domain.
5. Redeploy after adding the variables. On the first application save, the function creates the `Applications` tab if needed, writes the supplied header row if it is empty, freezes and bolds the header, adds a filter, and adds the Decision dropdown. It never clears the sheet. If the tab was created by an earlier version without the `Last Step Saved` column, the function adds that column header at the end.

Each row includes formulas in Auto Score and Total Score. The founder-entered score, decision, invitation, confirmation, signup, and notes columns are preserved when an applicant updates their answers. User answers are written as raw cell values, so text that begins with `=` is not evaluated as a sheet formula.

The function rate-limits by IP in process memory, uses an invisible honeypot and a minimum completion time, and allows requests only from the configured site origin. It reads existing rows by ApplicationID and normalized email before writing, and serializes writes inside one function instance. Google Sheets does not offer a unique constraint or cross-instance transaction, so simultaneous duplicate submissions handled by separate serverless instances can still race. For strict race-proof uniqueness, a shared database with a unique email index would be needed.

## Site values (set in Vercel, no code edits)

Set these in Vercel under Project Settings > Environment Variables, then redeploy. They are public values that appear on the page. Vite reads them at build time, so a change needs a new deployment. A blank value hides that item instead of showing a broken link or a placeholder.

| Variable | Example | Appears in | If blank |
| --- | --- | --- | --- |
| `VITE_APP_URL` | `https://bookworm-ai.app/qr` | "Open Bookworm" button next to the QR code | Defaults to `https://bookworm-ai.app/qr`, the address inside the QR image |
| `VITE_YOUTUBE_URL` | `https://www.youtube.com/@Christopher_GODZ-i_Downer` | Walkthrough link in the QR section, thank-you screen | Defaults to the Bookworm YouTube channel |
| `VITE_TIKTOK_URL` | `https://www.tiktok.com/@bookworm_ai.app` | Thank-you screen | Defaults to `https://www.tiktok.com/@bookworm_ai.app` |
| `VITE_NOTIFY_DATE` | `January 15, 2027` | FAQ, thank-you screen | Defaults to January 15, 2027 (applications close January 13, the beta starts January 18) |
| `VITE_BETA_DATES` | `January 18 to February 17, 2027` | Hero | Defaults to `January 18 to February 17, 2027` |
| `VITE_CONTACT_EMAIL` | `hello@example.com` | Footer and privacy page | Hidden |
| `VITE_PRIVACY_URL` | `/privacy` | Footer Privacy link | Uses the built-in `/privacy` page |

The QR code is a fixed image at `public/assets/bookworm-qr.png`. It opens `https://bookworm-ai.app/qr`. Replace the file to change it. The built-in privacy page is `privacy.html`. Review its wording before launch.

## Analytics

The site loads Vercel Web Analytics. Turn it on in the Vercel project under the Analytics tab. Page views, referrers, and countries are available on every plan. The form also sends two custom events, `Application Step Viewed` (with the step number and link source) and `Application Submitted`; Vercel shows custom events only on paid plans. No names, emails, or answers are sent to analytics.

The sheet itself is the most complete funnel: every applicant row has `Status` (Started or Applied), `Link Source`, and `Last Step Saved`, so you can filter to see where people stopped.

## Local development and checks

```sh
npm install
npm run dev
npm test
npm run build
```

The Vite development server shows the site. Form saves require the Google service-account environment variables and a spreadsheet shared with that account. To exercise the serverless endpoint locally, run the project with `vercel dev` after installing the Vercel CLI and signing in.

The automated tests cover server-side validation, duplicate-email row selection, the furthest-step column, header upgrades, and the allowed-origin rules. After setting the service-account variables, submit a test application and confirm the row and formulas appear in the `Applications` tab.

## Deploy to Vercel

Import this folder as a Vercel project. Keep the build command `npm run build` and output directory `dist` (also recorded in `vercel.json`). Add the spreadsheet variables, the `VITE_` site values, and `SITE_ORIGIN` if you use a custom domain, deploy, then submit a test application and confirm the row in Google Sheets before sharing the page.

