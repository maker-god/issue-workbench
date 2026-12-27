# Issue Workbench

[简体中文](README.zh-CN.md) · [MIT License](LICENSE)

Find public GitHub projects, read their issue templates and prepare a bug report or feature request in your browser. You can preview Markdown, check for sensitive details, search for similar issues and optionally request model reviews. **Issue Workbench never creates or submits an issue or changes anything on GitHub.**

## Run locally

Keep the project files together and open `index.html` in a modern browser with JavaScript enabled. No build step, packages, account or token are required to get started. Editing, local checks and export work offline without a model provider.

Some browsers restrict storage, clipboard access or network requests on `file://`. If Python 3 is available, run this command from the project directory and open [the local app](http://127.0.0.1:8000/).

```sh
python -m http.server 8000 --bind 127.0.0.1
```

Press Ctrl+C in the terminal to stop the server. File and HTTP addresses have separate storage. Export important drafts before switching.

## Find a project

The first visit opens **Discover**. If a draft or editor repository is already saved, the app opens **Write issue**. Switch views at any time. Choose **EN** or **中文** to change the interface.

1. Type a project name or a task such as `markdown editor`. The example buttons fill in English keywords without searching.
2. Optionally choose a programming language and sort by **Best match**, **Most stars** or **Recently updated**. Select **Search projects** or press Enter in the keyword field. Changing filters alone sends nothing.
3. Compare up to 10 public results in GitHub’s order. Each card shows the repository name, description, primary language, stars and update date where available. Stars and recent updates do not establish quality or safety. The app does not verify projects or releases.
4. Open **Repository** for the README, **Issues** for reported problems, **Pull requests** for proposed changes, or **Releases** for published versions. These links open GitHub. A project may disable issues or have no releases.

**View templates** fills in the repository on the Templates page without fetching anything. **Use in editor** replaces the local editor’s repository name and saves it with your drafts. It leaves the title and body unchanged and does not run an issue search.

Use up to 100 characters, including at least one letter or digit. Spaces and `. + # _ - /` are allowed. Advanced GitHub search qualifiers are unsupported. If no projects match, try fewer words or remove the language filter. If results are incomplete or unavailable, check the connection and retry manually. For rate limits, wait for the suggested time if shown.

## Read a repository’s issue templates

1. Open **Templates** and enter `owner/repo`, for example `vuejs/core`, or use **View templates** on a search result.
2. Select **List templates** to request the directory. Choose one file and select **Read template** to fetch its contents. Choosing the filename alone does not fetch it.
3. Check the repository and filename above the displayed source. For a supported YAML form, enter answers and select **Check required fields**. **Copy answers** copies filled sections separately from the editor draft.

**One form stays open in memory.** Listing again, changing the selection, switching languages, a failed request or rereading the same unchanged file keeps the current form, answers and check results. A newly selected file may differ from the one displayed. When a different file or revision loads and your answers differ from the initial values, choose **Keep answers** (also Esc) or **Clear and replace**. Keeping the form lets you copy answers before reading the other file again.

**Backups are optional.** By default, reloading or closing discards the open form. The browser may suppress its leave warning. Copy important answers before leaving. The editor’s draft autosave does not include these answers.

1. Choose **Back up in this tab**, review the privacy notice and confirm. One snapshot replaces the previous one in `sessionStorage["issue-workbench:template-tab:v1"]`. It contains the repository, filename, template source and current answers in plain text. Later edits do not update it. A local warning may miss sensitive information.
2. After reloading the same address in the same tab, open **Templates** and choose **Restore backup**. It works offline, reparses the saved source and checks the shape of every answer before replacing the form. Confirm before replacing active edits. Check required fields again. The saved copy may differ from the latest repository version.
3. **Delete backup** removes only the snapshot. Confirming **Clear drafts** also removes this tab’s backup and the open form. Scripts on the same origin can read session storage. Browsers may copy or restore sessions. Avoid shared devices and delete the backup explicitly. A new tab, changed address or closed session may not have the backup.
4. The JSON snapshot is limited to 524,288 UTF-16 code units. A browser may impose a smaller quota or block storage, especially on `file://`. If a save fails, copy your answers. Damaged or incompatible data leaves the open form unchanged.

### Template limits

- The reader checks only the default branch’s `.github/ISSUE_TEMPLATE` directory, examines at most 1,000 entries and lists up to 50 regular `.md`, `.yml` or `.yaml` files. It skips `config.yml` and `config.yaml`. A missing directory or empty list does not rule out project instructions elsewhere. Check the README.
- Filenames are limited to 255 UTF-16 code units. Start with a letter, number, underscore or hyphen. The remaining characters may also include combining marks, spaces, periods and parentheses. Consecutive periods are disallowed. Files must be UTF-8 without NUL, at most 128 KiB.
- YAML is limited to a single document, 4,096 lines (including a trailing empty line), 10 nested collection levels including the root, 80 body entries including Markdown, and 128 options per field. Use spaces for indentation. The reader accepts simple mappings and lists, quoted or plain single-line text, common `|` and `>` blocks and a few inline forms. Double quotes support fixed-width hexadecimal escapes such as `\x21`, `\u4E2D` and `\U0001F331`. Single quotes and block text preserve backslashes.
- The metadata keys `labels`, `assignees` and `projects` accept string arrays or nonempty comma-separated text. Flat inline lists allow quoted commas, brackets and escaped quotes. A boolean `textarea.render` is a nonstandard display hint. The reader flags it and ignores formatting while checking explicit rules. It does not apply labels, assignments, projects or code formatting. See [GitHub’s issue form syntax](https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests/syntax-for-issue-forms) and [form schema](https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests/syntax-for-githubs-form-schema).
- Supported controls are Markdown instructions, `input`, `textarea`, single- and multiple-choice `dropdown` and `checkboxes`. The check looks for nonblank text or a valid selection when `validations.required: true` is set. A checkbox group counts as one field and needs every option marked `required: true`. Prefilled values and supported defaults count. The check does not judge accuracy or enforce title hints.
- This is a YAML subset. Tabs, anchors, aliases, tags, complex inline collections, multiline quoted strings, invalid escapes, duplicate keys, unknown controls and unsupported validation rules can prevent parsing. File uploads, group-level checkbox validations and unsupported defaults (including a default with None or n/a) are outside the supported subset. Markdown files and rejected forms show source for manual review with **no required-field check**. A recognized form without explicit requirements also asks for manual review. Wording and stars never create rules.

## Write and export

1. Choose **Write issue**. Changing languages updates labels and generated headings while preserving your text. **Bug report** and **Feature request** keep separate drafts.
2. Enter a title and fill in the starred fields. Select the progress indicator or **Check fields** to mark empty required fields and focus the first one. You can export a partial draft. A complete indicator checks presence only. Verify the facts yourself.
3. Review the live preview and toggle **Source** to see the exact Markdown. The preview supports headings, lists, quotes, emphasis and code. Links, images and HTML stay as text. Rendering on GitHub may differ.
4. Review privacy warnings, then choose **Copy Markdown** or **Download .md**. The export includes the title as a heading and only filled sections. If clipboard access fails, copy the selected text manually with Ctrl+C or Cmd+C.

## Privacy and limits

**Local drafts.** The browser saves both drafts, the editor’s repository name, language and selected built-in template in plain text under `localStorage["issue-workbench:v1"]`. Discovery queries, search results and warnings are not saved. Only a confirmed manual backup stores template answers in session storage. If saving fails, export before leaving. **Clear drafts** removes both drafts, the repository, preferences and this tab’s manual backup after confirmation. It cannot remove other tabs’ copies, downloads or clipboard contents.

**Local checks.** Rules flag possible credentials, email addresses, phone numbers, IP addresses and user folder paths in the active draft and repository. **They can miss sensitive information and raise false alarms.** Warnings do not redact the saved draft or export and do not stop autosave. Remove private details before pasting logs, copying or sharing.

**Public GitHub requests.** Each action below sends a separate anonymous GET to `api.github.com`. Discovery sends the keywords and filters to `/search/repositories`. Template listing sends the repository and directory to the Contents API. Reading adds the selected filename. Local privacy warnings in these inputs block the corresponding request. No GitHub credentials are requested or stored. The app sends no cookies, referrer, model key, draft body or template answers to the API. GitHub can see your IP address. Opening an external link visits GitHub in your browser.

**Recovery.** GitHub requests time out after 15 seconds. A failed refresh with unchanged search inputs keeps previous project or issue results in memory and marks them as possibly outdated. Stale issue links are excluded from new model previews. Editing the search inputs clears results. Missing or filtered data may be incomplete. A failed template request keeps the displayed form. Leaving the page cancels pending lookups. Returning online never triggers a retry.

For rate limits, use the suggested local date and time when available. The app uses a valid `Retry-After` delay or HTTP date, falling back to `X-RateLimit-Reset` for rate limits. A 503 response can also provide `Retry-After`. Browser access to response headers varies. Without a usable reset time, wait at least a minute and increase the wait if still limited. Retry manually. Redirects are refused, so check for repository renames if a request fails.

**Similar issue search.** In **Write issue**, enter a public repository in `owner/repo` format and review the displayed title keywords. Only activating **Search** sends a request to `/search/issues`. A warning in the title or repository blocks the request.

- The query uses the repository and up to two title terms, which may cover an entire short title.
- Search covers issue titles only. The browser ranks the first 30 matches by overlap between sets of adjacent character pairs (Sørensen–Dice), ignoring case, spaces and punctuation. Up to eight results show a link, state and score. Ties keep GitHub’s order. Similar wording alone cannot establish a duplicate.
- For empty or partial results, check the repository and try different title words. If the network fails or the search times out, check connectivity. If rate limited, wait for the suggested retry time when shown. Retries are manual.

## Optional multi-agent review

### Set up a provider

Under **Multi-agent review**, choose **Set up review**. Enter one full OpenAI-compatible Chat Completions URL, such as `https://models.example.invalid/v1/chat/completions` (a placeholder), and a model ID for each role. All three roles can use the same model. Use HTTPS. HTTP is accepted only on `localhost`, `127.0.0.1` or `[::1]`. Leave credentials, query strings and fragments out of the URL.

Verify the destination, provider’s retention policy, pricing and browser access (CORS) before sharing any text. If required, enter a temporary, low-privilege API key. It goes in the provider’s `Authorization: Bearer` header, never in a request body or GitHub search. **Browser developer tools can reveal request headers.** Avoid using privileged keys or pasting secrets into drafts.

The app keeps the endpoint, model names and optional key in memory only. Changing the endpoint, selecting **Forget key**, confirming **Clear drafts** or leaving the page clears the key.

### Check what will leave the browser

Choose **Review requests** to preview the destination, model IDs, cost warning and all three request bodies locally. The preview hides the temporary key. The editor’s repository field is excluded from model requests. **Local checks and model reviews can both miss sensitive information.** Review every request before confirming. A provider can see any sensitive text that remains.

| Reviewer | Data included after local checks |
| --- | --- |
| Duplicates | The trimmed draft title and each available candidate’s number, state and title. Run GitHub search separately. A flagged candidate title excludes that entire candidate. A blank or flagged draft title produces `{"title":"","candidates":[]}` with no `withheld` marker. Without a usable title or candidates, the reviewer is asked to suggest search terms only. |
| Missing details | The built-in template type and structured draft fields, including the title. |
| Privacy review | The same template type and fields as Missing details. |

For **Missing details** and **Privacy review**, a flagged field keeps `id`, `label` and `required`, adds `"withheld": true` and omits the `value` property entirely. An unflagged empty field still includes `"value": ""`.

**Select Confirm & send 3 requests only if you are comfortable sharing all three bodies.** This starts three independent, concurrent POST requests that may each incur a charge. The app treats draft text and candidate titles as untrusted data. Models may still misinterpret them or give inaccurate advice.

Each role has a 45-second timeout. A successful response needs non-streaming JSON with nonblank text in `choices[0].message.content`. The progress count includes all finished requests. The final count includes only roles that returned usable text.

- The app shows a local status for access errors (401/403), rate limits (429), other service errors, network or CORS failures, unusable responses, timeouts and cancellations. It does not display the provider’s error body. Successful replies remain visible if other roles fail.
- **Cancel remaining** stops waiting for unfinished requests. It cannot recall data already sent or guarantee that charges will be waived. Editing the draft or switching built-in templates cancels pending reviews and clears the results.

### Reply and summary limits

Both limits count UTF-16 code units. Some characters, including many emoji, use two units.

- **Individual reply.** The app masks exact matches of the temporary key before measuring the text. If it exceeds 4,000 units, the app takes the first 3,999, drops a trailing high surrogate if present and appends `…`. The displayed reply is at most 4,000 units including the ellipsis.
- **Combined suggestions.** Once all three requests finish, the app creates one entry per role locally, even if all three fail. For each success, it trims the displayed text and takes its first line. If that line exceeds 240 units, it keeps the first 240 and adds `…` outside that limit. This cut can split a two-unit character. Failed, timed-out or cancelled roles show their status. No fourth model call is made.

**Acknowledge review** only marks the review as read. Reviewers never edit your text or submit an issue.

## Test

With Node.js 22+ available, run the unit tests from the project directory.

```sh
node --test tests/*.test.cjs
```

With the local server running, open [the browser tests](http://127.0.0.1:8000/tests/browser.html) and check the summary for failures. Mock GitHub responses cover discovery filters and links, separate list and read requests, similar issues, empty results, network failures and rate limits. Small original YAML examples exercise Unicode escapes, explicit requirements, manual fallback, preserving answers across listings and failed reads, and keeping or replacing edits. The tests simulate the leave-warning event. Whether the native prompt appears depends on the browser. They also simulate storage, clipboard, downloads and model requests, including consent, concurrent reviews, partial failure, cancellation and key handling. No live GitHub or model service is contacted or verified by these tests.

The optional commands below use an installed Chrome or Edge with an isolated temporary profile. Pass the browser name or executable path. The HTTP suite starts its own short-lived loopback server. It also covers manual backup consent, invalid snapshots, quota failures, offline restoration, stale results and rate-limit hints. The direct-file test loads the original page, then uses a temporary copy to check title-only autosave, reload, template validation, relisting, actual session storage recovery, deletion and reopening. Automated tests use synthetic data and no live GitHub or model service. Both browsers use Chromium. These checks do not cover Firefox, Safari, mobile devices or native leave prompts.

```sh
node tests/browser-run.cjs chrome
node tests/browser-run.cjs edge
node tests/file-reload.cjs chrome
node tests/file-reload.cjs edge
```

### Manual checks

Use a separate browser profile or an empty test origin to protect existing drafts.

1. In **Discover**, choose an example and change the language filter. Check that no GitHub request appears in the Network panel. Open **Templates** and enter a repository without listing files. No request should appear.
2. Open **Write issue** and enter only a title. Wait for **Saved locally**, press F5 and verify the editor reopens with the title and preview restored. Change languages, write a different feature title, then switch back and verify both drafts stay separate.
3. Use Tab and Shift+Tab to navigate, Enter or Space to activate buttons and Esc to dismiss dialogs. Check focus and missing-field prompts at desktop and phone widths.
4. In the browser’s Network panel, select **Offline**. Enter `vuejs/core` and put `reader@example.invalid` in the title. Activate **Search** and verify the warning and absence of a GitHub request. Try `token=example` in the description and check the field warning. Remove both examples.
5. Still offline, use the title `Modal loses focus`. Verify that only activating **Search** triggers a failed request and that the editor remains usable. Restore the network setting.
6. Add a numbered list and `**bold**` text. Compare the preview, source, copied text and downloaded file.
7. Test the review preview only. Put `reader@example.invalid` in the description. In **Set up review**, use `https://models.example.invalid/v1/chat/completions` and `demo` for each model. Leave the key blank. Choose **Review requests** and verify that all three bodies omit the email, the flagged field is marked as `withheld` and the Network panel shows no model requests. **Cancel without confirming.** Do not send test data to a real provider.
8. Cancel **Clear drafts** once, then confirm and reload. Check that both drafts and the repository are empty.
