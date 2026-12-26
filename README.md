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

**Copy important answers before reloading or closing.** The app asks the browser to warn about edits, but the browser may suppress the prompt. Reloading, closing or confirming **Clear drafts** discards temporary answers. They are never saved with the editor draft.

### Template limits

- The reader checks only the default branch’s `.github/ISSUE_TEMPLATE` directory, examines at most 1,000 entries and lists up to 50 regular `.md`, `.yml` or `.yaml` files. It skips `config.yml` and `config.yaml`. A missing directory or empty list does not rule out project instructions elsewhere. Check the README.
- Filenames are limited to 255 UTF-16 code units. Start with a letter, number, underscore or hyphen. The remaining characters may also include combining marks, spaces, periods and parentheses. Consecutive periods are disallowed. Files must be UTF-8 without NUL, at most 128 KiB.
- YAML is limited to a single document, 4,096 lines (including a trailing empty line), 10 nested collection levels including the root, 80 body entries including Markdown, and 128 options per field. Use spaces for indentation. The reader accepts simple mappings and lists, quoted or plain single-line text, common `|` and `>` blocks and a few inline forms. Double quotes support fixed-width hexadecimal escapes such as `\x21`, `\u4E2D` and `\U0001F331`. Single quotes and block text preserve backslashes.
- Supported controls are Markdown instructions, `input`, `textarea`, single- and multiple-choice `dropdown` and `checkboxes`. The check looks for nonblank text or a valid selection when `validations.required: true` is set. A checkbox group counts as one field and needs every option marked `required: true`. Prefilled values and supported defaults count. The check does not judge accuracy or enforce title hints.
- This is a YAML subset. Tabs, anchors, aliases, tags, complex inline collections, multiline quoted strings, invalid escapes, duplicate keys, unknown controls and unsupported validation rules can prevent parsing. Markdown files and rejected forms show source for manual review with **no required-field check**. A recognized form without explicit requirements also asks for manual review. Wording and stars never create rules.

## Write and export

1. Choose **Write issue**. Changing languages updates labels and generated headings while preserving your text. **Bug report** and **Feature request** keep separate drafts.
2. Enter a title and fill in the starred fields. Select the progress indicator or **Check fields** to mark empty required fields and focus the first one. You can export a partial draft.
3. Review the live preview and toggle **Source** to see the exact Markdown. The preview supports headings, lists, quotes, emphasis and code. Links, images and HTML stay as text. Rendering on GitHub may differ.
4. Review privacy warnings, then choose **Copy Markdown** or **Download .md**. The export includes the title as a heading and only filled sections. If clipboard access fails, copy the selected text manually with Ctrl+C or Cmd+C.

## Privacy and limits

**Local drafts.** The browser saves both drafts, the editor’s repository name, language and selected built-in template in plain text under `localStorage["issue-workbench:v1"]`. Discovery keywords, search results, warnings and temporary repository form answers are not saved by the app. If saving fails, export before leaving. On a shared device, confirm **Clear drafts** to remove both drafts, the repository and saved preferences. Downloads and clipboard contents remain.

**Local checks.** Rules flag possible credentials, email addresses, phone numbers, IP addresses and user folder paths in the active draft and repository. **They can miss sensitive information and raise false alarms.** Warnings do not redact the saved draft or export and do not stop autosave. Remove private details before pasting logs, copying or sharing.

**Public GitHub requests.** Each action below sends a separate anonymous GET to `api.github.com`. Discovery sends the keywords and filters to `/search/repositories`. Template listing sends the repository and directory to the Contents API. Reading adds the selected filename. Local privacy warnings in these inputs block the corresponding request. No GitHub credentials are requested or stored. The app sends no cookies, referrer, model key, draft body or template answers to the API. GitHub can see your IP address. Opening an external link visits GitHub in your browser.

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

Choose **Review requests** for a local preview. Check the destination, model names, cost warning and all three complete request bodies. The key is hidden. The local check flags entire fields for omission. A flagged draft field has an empty value and a `withheld` marker. A flagged candidate title removes that candidate entirely. The repository name is checked locally and excluded from model requests.

| Reviewer | Data included after local checks |
| --- | --- |
| Duplicates | Draft title and the number, state and title of each available GitHub candidate. Run GitHub search separately to get candidates. Without a usable title or candidates, this role can only suggest search terms. |
| Missing details | Structured fields of the current draft, including its title. |
| Privacy review | Structured fields of the current draft, including its title. This reviewer can see text that local rules missed. |

**Select Confirm & send 3 requests only if you are comfortable sharing all three bodies.** This starts three independent, concurrent POST requests that may each incur a charge. The app treats draft text and candidate titles as untrusted data. Models may still misinterpret them or give inaccurate advice.

Each request has a 45-second timeout. Successful reviews remain visible if another fails. For authentication, rate limit, service or network errors, check the key, quota, endpoint and provider’s CORS settings before retrying. The service must return non-streaming JSON with text in `choices[0].message.content`. Use **Cancel remaining** to stop waiting. Editing the draft or changing templates cancels pending reviews and clears old results. Cancellation cannot recall data already sent or guarantee that charges will be waived.

The app collects the first line of each successful review into **Combined suggestions** locally. No fourth model call is made. **Acknowledge review** only marks the review as read. Reviewers never edit your text or submit an issue.

## Test

With Node.js 22+ available, run the unit tests from the project directory.

```sh
node --test tests/*.test.cjs
```

With the local server running, open [the browser tests](http://127.0.0.1:8000/tests/browser.html) and check the summary for failures. Mock GitHub responses cover discovery filters and links, separate list and read requests, similar issues, empty results, network failures and rate limits. Small original YAML examples exercise Unicode escapes, explicit requirements, manual fallback, preserving answers across listings and failed reads, and keeping or replacing edits. The tests simulate the leave-warning event. Whether the native prompt appears depends on the browser. They also simulate storage, clipboard, downloads and model requests, including consent, concurrent reviews, partial failure, cancellation and key handling. No live GitHub or model service is contacted or verified by these tests.

If Chrome is installed, run the optional direct-file regression test. It loads the original page, then uses a temporary copy and isolated profile to test a title-only draft, automatic saving, page reload and reopening. It also checks a simulated YAML form with a Unicode escape, a required field and retained answers after listing and reading again. You can pass the full path to the Chrome executable as the first argument. These tests do not contact GitHub.

```sh
node tests/file-reload.cjs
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
