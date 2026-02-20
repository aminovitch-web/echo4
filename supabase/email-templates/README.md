# Supabase Auth Email Templates

Use these templates to replace the default Supabase Auth emails:

- `confirm-signup.html` for signup confirmation
- `reset-password.html` for password recovery

## Apply in Supabase Dashboard

1. Open your project in Supabase.
2. Go to `Authentication` -> `Emails` -> `Templates`.
3. Update:
   - `Confirm signup`
   - `Reset password`
4. Paste the corresponding HTML from this folder.
5. Set subjects:
   - Confirm signup: `Confirm your Echo4 account`
   - Reset password: `Reset your Echo4 password`

## Required URL config

In `Authentication` -> `URL Configuration`, ensure:

- `Site URL` is your app URL.
- `Redirect URLs` includes:
  - `http://localhost:3000/reset-password`
  - `https://your-domain.com/reset-password`

These templates use Supabase placeholder:

- `{{ .ConfirmationURL }}`

