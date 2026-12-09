# Bookworm AI Founding Readers

Mobile-first Bookworm AI beta landing page and seven-step Founding Readers application. The site uses the supplied Bookworm artwork and a QR code generated from the configured app destination. Form answers are sent to a same-origin Vercel function and stored in a Google Sheet. Partial answers are also kept in the browser so applicants can resume after a refresh.

## Google Sheets setup

1. Create a Google Cloud service account and enable the Google Sheets API for its project.
2. Use the spreadsheet you provided. Its ID is prefilled in `.env.example` as `1EcG7o3WW81JJM0tnWVglsh5pnizZDF0oTGfbP-PE8Sg`.
3. Share the spreadsheet with the service account email as **Editor**.
4. Add these environment variables in Vercel Project Settings, under Environment Variables:
   - `GOOGLE_SHEETS_CLIENT_EMAIL`: service account email.
   - `GOOGLE_SHEETS_PRIVATE_KEY`: private key from the service account JSON. Paste the full key; Vercel can preserve the newlines. Literal `\n` separators are also supported.
   - `GOOGLE_SHEETS_SPREADSHEET_ID`: spreadsheet ID.
   - `SITE_ORIGIN`: deployed site origin, such as `https://your-custom-domain.example`. Use the origin only, without a path. If omitted, the function uses Vercel's production URL or deployment URL.
5. Redeploy after adding the variables. On the first application save, the function creates the `Applications` tab if needed, writes the supplied header row if it is empty, freezes and bolds the header, adds a filter, and adds the Decision dropdown. It never clears the sheet.

Each row includes formulas in Auto Score and Total Score. The founder-entered score, decision, invitation, confirmation, signup, and notes columns are preserved when an applicant updates their answers. User answers are written as raw cell values, so text that begins with `=` is not evaluated as a sheet formula.

The function rate-limits by IP in process memory, uses an invisible honeypot and a minimum completion time, and allows requests only from the configured site origin. It reads existing rows by ApplicationID and normalized email before writing, and serializes writes inside one function instance. Google Sheets does not offer a unique constraint or cross-instance transaction, so simultaneous duplicate submissions handled by separate serverless instances can still race. For strict race-proof uniqueness, a shared database with a unique email index would be needed.

## Site values to replace

Edit `src/site-config.js`. Replace each exact placeholder token with its real value. The hero QR is generated from `{{APP_URL}}`; until replaced, it encodes that literal token. Unconfigured links remain disabled rather than opening an invalid address.

| Placeholder | Appears in |
| --- | --- |
| `{{APP_URL}}` | Hero poster QR code |
| `{{YOUTUBE_URL}}` | Hero walkthrough link and thank-you screen |
| `{{TIKTOK_URL}}` | Thank-you screen |
| `{{NOTIFY_DATE}}` | Beta steps, FAQ, and thank-you screen |
| `{{BETA_START_DATE}}` | Beta steps |
| `{{PRIVACY_URL}}` | Footer Privacy link |
| `{{CONTACT_EMAIL}}` | Footer contact link |

## Local development and checks

```sh
npm install
npm run dev
npm test
npm run build
```

The Vite development server shows the site. Form saves require the Google service-account environment variables and a spreadsheet shared with that account. To exercise the serverless endpoint locally, run the project with `vercel dev` after installing the Vercel CLI and signing in.

The automated tests cover server-side validation and duplicate-email row selection. The spreadsheet ID is now prefilled, but the `Applications` tab and a test row have not been created because this session has no connected Google Sheets editing session or service-account credentials. After connecting Sheets and setting the service-account variables, submit a test application and confirm the row and formulas appear in the `Applications` tab.

## Deploy to Vercel

Import this folder as a Vercel project. Keep the build command `npm run build` and output directory `dist` (also recorded in `vercel.json`). Add the spreadsheet variables and `SITE_ORIGIN`, replace the site placeholders, deploy, then submit a test application and confirm the row in Google Sheets before sharing the page.

