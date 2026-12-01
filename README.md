# Lumina Connect — starter app

A mobile-first PWA starter connected to the existing Supabase project.

## Files
- `index.html` — customer and admin screens
- `app.js` — Supabase authentication, chat, inbox, and realtime refresh
- `styles.css` — responsive interface
- `manifest.json`, `icon.svg`, `service-worker.js` — installable PWA support

## Deploy to GitHub Pages
1. Upload all files in this folder to the root of `mar-cabarles/lumina-connect`.
2. In GitHub, open **Settings → Pages**.
3. Under Build and deployment, choose **Deploy from a branch**.
4. Select `main` and `/ (root)`, then Save.
5. Wait for GitHub Pages to publish the site.

## Supabase checks
This starter uses the project URL and publishable key supplied by the project owner. The publishable key is designed for browser use; never put a `service_role` or secret key in frontend files.

The current database must have:
- `profiles`, `conversations`, `messages`, `notifications`
- the existing `handle_new_user`, `handle_new_message`, and `is_admin` functions
- RLS policies allowing a customer to read their own conversation/messages and insert messages into their own conversation, and allowing Admin to view/reply across conversations
- `messages`, `notifications`, and `conversations` included in `supabase_realtime`

## Important limitations of this first starter
- Customer access uses Supabase anonymous sign-in. The browser keeps the session on that device; clearing site data or changing phones loses that anonymous identity.
- Anonymous sign-in is not phone-number verification. This version does not automatically match a customer to the old water-ordering records and does not provide Admin-assisted identity verification yet.
- Admin login uses the Admin email/password account already created in Supabase.
- Do not advertise this to customers as a secure verified customer identity system until the assisted activation workflow and account recovery are implemented and tested.
- Do not use this starter for sensitive personal information. Keep messages limited to ordinary customer-service conversations.

## Testing
1. Open the published site in a private/incognito window and choose **Continue as customer**.
2. Send a test message.
3. Sign in as Admin from a separate browser/device and verify the conversation appears.
4. Reply as Admin and confirm the customer sees the reply.
5. Test with two separate customer browser sessions to confirm conversations are private.

If a query fails, inspect the exact Supabase error before changing RLS policies or database tables.
