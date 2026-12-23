# Turn the app on: Supabase and email confirmation

Follow the parts in order. Each link opens the right Supabase page; if it asks, pick your project. Part A gets sign-up working for any email address. Part B makes every new account confirm its email with a one-time code, and adds Forgot password.

## Part A: Supabase

**1. Wake the project up.** Open the [Supabase dashboard](https://supabase.com/dashboard/organizations), choose your organization, then the paused project, then **Resume project**. Wait until it shows as active. Your data, address and keys stay the same. A free project pauses again after about a week without use, and can be resumed for up to a year.

**2. See which database updates are missing.** Open the [SQL Editor](https://supabase.com/dashboard/project/_/sql/new), paste this and choose **Run**:

```sql
select to_regprocedure('public.block_b_classroom_view()') is not null as m009,
       to_regprocedure('public.account_reset(text)') is not null as m010,
       to_regprocedure('public.block_b_claim_classroom(uuid,boolean)') is not null as m011,
       to_regprocedure('public.account_sign_in_email(text)') is not null as m012,
       to_regprocedure('public.account_attempt(text,text,boolean)') is not null as m013;
```

- `m009` true and the other four false is what we expect. Go to step 3.
- If all are true, skip step 3.
- For anything else, stop and check before running more SQL. Running the same update twice gives an error.

**3. Run the four missing updates.** In PowerShell, in the project folder, run this. It copies updates 010 to 013:

```powershell
Get-Content supabase\migrations\20261218*.sql, supabase\migrations\20261222*.sql -Encoding UTF8 | Set-Clipboard
```

Open a new SQL Editor tab, paste with Ctrl+V and choose **Run**. Supabase may warn about destructive statements, because the updates include `delete` inside functions; nothing is deleted when you run them. Then run the step 2 query again: all five should be true.

**4. Let anyone sign up.** Open [Sign In / Providers](https://supabase.com/dashboard/project/_/auth/providers). Turn on **Allow new users to sign up**. This is what limits the app to the one account you added by hand. Under **Email**:

- keep the provider on
- turn **Confirm email** off for now
- set the minimum password length to 10
- for password requirements choose letters and digits

Save.

**5. Check the keys.** In `.env.local`, `TRACKER_WORKER_SERVICE_KEY` must be the project's secret key from [Settings > API Keys](https://supabase.com/dashboard/project/_/settings/api-keys/). Creating accounts and username sign-in need it. Never share it or put it on GitHub.

**6. Try it.** Run `npm run build` and `npm start`, open the address in `APP_URL`, choose **Create an account**, and use an email address you have never used here. You should land on the Overview.

## Part B: email confirmation with a code

**Just a few testers?** You can skip steps 1 to 3 and keep Supabase's built-in sender. It only delivers to members of your Supabase organization (invite each tester under [Team](https://supabase.com/dashboard/org/_/team)), sends at most 2 emails an hour for the whole project on every plan, and lets each person ask for a new code once a minute. Supabase says it is for testing, not production. Then do steps 5 to 7.

Otherwise you need your own sender, because the built-in one has those limits. Pick one:

| Sender | Needs | Good for |
| --- | --- | --- |
| **Gmail** (start here) | A Google account with 2-Step Verification | A class or a college project. No website name to buy. |
| [Resend](https://resend.com/docs/send-with-supabase-smtp) | A domain you own, such as `yourapp.com` | A public launch. Without a domain it only emails you. |

**1. Make a Gmail account for the app.** Use a new one, not your personal account, because every student sees the address. Turn on [2-Step Verification](https://myaccount.google.com/signinoptions/two-step-verification) for it.

**2. Create an app password.** Open [App passwords](https://myaccount.google.com/apppasswords), type `Student Tracker` and choose **Create**. Google shows 16 letters once. Copy them, without the spaces. This goes only into Supabase, never into the code.

**3. Connect Gmail to Supabase.** Open [SMTP settings](https://supabase.com/dashboard/project/_/auth/smtp), turn on custom SMTP and fill in:

| Field | Value |
| --- | --- |
| Sender email | the new Gmail address |
| Sender name | Student Tracker |
| Host | `smtp.gmail.com` |
| Port | `587` |
| Username | the new Gmail address |
| Password | the 16-letter app password |

Save. Supabase then allows 30 emails an hour; raise that under [Rate Limits](https://supabase.com/dashboard/project/_/auth/rate-limits) before a whole class joins. Gmail stops at about 500 emails a day.

**4. Set the app's address.** Open [URL Configuration](https://supabase.com/dashboard/project/_/auth/url-configuration). Set **Site URL** to exactly the value of `APP_URL`, and add the same address followed by `/auth/confirm` to **Redirect URLs**. While `APP_URL` is `http://localhost:3000`, links in emails open only on your own computer. Change both to the real address when you deploy.

**5. Change two email templates.** Open [Email Templates](https://supabase.com/dashboard/project/_/auth/templates). Replace the body of **Confirm signup**:

```html
<h2>Your Student Tracker code</h2>
<p>Enter this code in the app to finish creating your account:</p>
<p style="font-size:28px;letter-spacing:6px"><strong>{{ .Token }}</strong></p>
<p>Or <a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email">confirm with this link</a> on this device.</p>
<p>If you did not sign up, ignore this message.</p>
```

and of **Reset password**:

```html
<h2>Reset your password</h2>
<p>Choose the link below to set a new Student Tracker password.</p>
<p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery">Set a new password</a></p>
<p>If you did not ask for this, ignore this message.</p>
```

Save each one. `{{ .Token }}` is the code; without it the email has no code to type. The links must look exactly like this, or the app refuses them. Under [Sign In / Providers](https://supabase.com/dashboard/project/_/auth/providers) > **Email**, **Email OTP expiration** sets how long a code lasts (3600 seconds is fine; it also applies to email links).

**6. Switch it on.** Turn **Confirm email** on under [Sign In / Providers](https://supabase.com/dashboard/project/_/auth/providers) and save. That alone makes new accounts enter the code. For **Forgot password?** too, also set `TRACKER_EMAIL_LINKS=true` in `.env.local` (and on your host once deployed) and restart the app.

**7. Test it.** Create an account with an email address outside your Supabase team. The app moves to **Enter your code**. Type the code from the email (check spam) and choose **Confirm email**: you should land on the Overview. Try a wrong code once to see it refused, and **Send a new code** to see a fresh email arrive. Then sign out and try **Forgot password?**

Accounts made before this step stay as they are; nobody has to confirm again.

## If something goes wrong

| You see | Likely cause |
| --- | --- |
| Sign-in services are temporarily unavailable | The project is paused, a key is wrong, updates 012 or 013 are missing, or Supabase could not send the email (check the app password). Supabase shows the reason under Authentication > Logs. |
| New accounts are turned off | Part A step 4 |
| This link is invalid or has expired | The link was already used, is too old, or the template was not changed |
| That code is wrong or has expired | A typo, an older email's code after **Send a new code**, or the code is past its expiry |
| The email has a link but no code | The Confirm signup template is missing `{{ .Token }}` |
| A new account goes straight in | **Confirm email** is still off in Supabase |
| No email arrives | Spam folder, the hourly limit, or custom SMTP not saved |
