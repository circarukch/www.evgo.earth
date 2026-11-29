# Company documents: one-time setup (about 15 minutes)

The page `documents.html` lets a visitor enter name, email and mobile, receive a
6-digit code by email, and then download the files you put in a private Supabase
folder. Free plan, no DNS changes, GoDaddy email untouched.

## 1. Create the Supabase project
1. Go to https://supabase.com and sign up (Google or GitHub sign-in is fine).
2. **New project**: name `evgo-documents`, set a strong database password (keep it yourself),
   region **South Asia (Mumbai)**, plan **Free**.

## 2. Run the setup script
1. Left menu **SQL Editor** > **New query**.
2. Paste the whole setup script (posted in the chat, and saved as `setup.sql` next to this file) and press **Run**.
   It creates the private `documents` folder and the visitor / download log.

## 3. Send codes from ukch@evgo.earth (GoDaddy mailbox)
1. **Authentication** > **Emails** > **SMTP Settings** tab > enable **Custom SMTP**.
2. Sender email `ukch@evgo.earth`, sender name `EVGO`.
3. Host `smtpout.secureserver.net`, port `465`, username `ukch@evgo.earth`,
   password = your mailbox password (type it here yourself; never share it).
   If your mailbox is GoDaddy's Microsoft 365 email instead, use host `smtp.office365.com`, port `587`.
4. **Authentication** > **Rate Limits**: set "emails sent per hour" to 30 or so.

## 4. Make the email show a code instead of a link
**Authentication** > **Emails** > **Templates** tab. In both **Confirm signup** and **Magic Link**, set:

- Subject: `Your EVGO verification code`
- Body:
  ```html
  <h2>Your EVGO verification code</h2>
  <p>Enter this code on www.evgo.earth to download the company documents:</p>
  <p style="font-size:28px;font-weight:700;letter-spacing:6px">{{ .Token }}</p>
  <p>The code expires in 1 hour. If you did not request it, ignore this email.</p>
  ```

## 5. Allow the website address
**Authentication** > **URL Configuration**: Site URL `https://www.evgo.earth`.

## 6. Upload the documents
**Storage** > `documents` > **Upload file**. The list on the website shows each file's
name, so name files clearly. A number prefix sets the order and is hidden on the site,
for example `01-EVGO-Company-Presentation.pdf`, `02-EVGO-Financial-Summary.pdf`.
To remove a file from the site, delete it here. No website change is needed.

## 7. Connect the website
**Project Settings** > **API**: copy the **Project URL** and the **anon public** key and send
them to Claude (both are safe to share). They go into `assets/documents-config.js`.

## Seeing who downloaded what
**SQL Editor** > run `select * from document_download_log;`
or **Table Editor** > `document_visitors` for everyone who verified.

## Notes
- Free projects pause after 7 days without use; the GitHub Action
  `Keep documents backend awake` pings it every 3 days.
- Files never have public links; each download uses a link that expires in 2 minutes.
