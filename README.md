# Issue Workbench

[简体中文](README.zh-CN.md) · [MIT License](LICENSE)

Prepare a bug report or feature request in your browser. Review the Markdown, check for sensitive details and optionally look for similar public GitHub issues or ask three AI reviewers for feedback. **Issue Workbench never creates or submits an issue.**

## Run locally

Keep the project files together and open `index.html` in a modern browser with JavaScript enabled. No build step, packages, account or token are required to get started. Editing, local checks and export work offline without a model provider.

Some browsers restrict storage, clipboard access or network requests on `file://`. If Python 3 is available, run this command from the project directory and open [the local app](http://127.0.0.1:8000/).

```sh
python -m http.server 8000 --bind 127.0.0.1
```

Press Ctrl+C in the terminal to stop the server. File and HTTP addresses have separate storage. Export important drafts before switching.

## Write and export

1. Select **EN** or **中文**. Changing languages updates labels and generated headings while preserving your text. **Bug report** and **Feature request** keep separate drafts.
2. Enter a title and fill in the starred fields. Select the progress indicator or **Check fields** to mark empty required fields and focus the first one. You can export a partial draft.
3. Review the live preview and toggle **Source** to see the exact Markdown. The preview supports headings, lists, quotes, emphasis and code. Links, images and HTML stay as text. Rendering on GitHub may differ.
4. Review privacy warnings, then choose **Copy Markdown** or **Download .md**. The export includes the title as a heading and only filled sections. If clipboard access fails, copy the selected text manually with Ctrl+C or Cmd+C.

## Privacy and limits

**Local drafts.** The browser saves both drafts, repository name, language and selected template in plain text under `localStorage["issue-workbench:v1"]`. Search results and warnings are temporary. If saving fails, export before leaving. On a shared device, confirm **Clear drafts** to remove both drafts, the repository and saved preferences. Downloads and clipboard contents remain.

**Local checks.** Rules flag possible credentials, email addresses, phone numbers, IP addresses and user folder paths in the active draft and repository. **They can miss sensitive information and raise false alarms.** Warnings do not redact the saved draft or export and do not stop autosave. Remove private details before pasting logs, copying or sharing.

**Optional GitHub search.** Enter a public repository in `owner/repo` format, such as `vuejs/core`, and review the displayed title keywords. Only activating **Search** sends a GET request to `https://api.github.com/search/issues`. A warning in the title or repository blocks the request.

- The query uses the repository and up to two title terms, which may cover an entire short title. The app sends no draft body, token, cookies or referrer. GitHub can see your IP address. Opening a result visits GitHub in a new tab.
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

With the local server running, open [the browser tests](http://127.0.0.1:8000/tests/browser.html) and check the summary for failures. The page simulates storage, clipboard, downloads and GitHub responses, including empty results, network failure and rate limiting. Simulated model requests exercise the preview and confirmation, concurrent reviews, partial failure, cancellation, key handling and acknowledgment without changing the draft. These tests need no provider account or real key.

If Chrome is installed, run the optional direct-file regression test. It loads the original page, then uses a temporary copy and isolated profile to test a title-only draft, automatic saving, page reload and reopening. You can pass the full path to the Chrome executable as the first argument. No test sends a search to GitHub.

```sh
node tests/file-reload.cjs
```

### Manual checks

Use a separate browser profile or an empty test origin to protect existing drafts.

1. Enter only a title. Wait for **Saved locally**, press F5 and verify the title returns. Change languages, write a different feature title, then switch back and verify both drafts stay separate.
2. Use Tab and Shift+Tab to navigate, Enter or Space to activate buttons and Esc to dismiss dialogs. Check focus and missing-field prompts at desktop and phone widths.
3. In the browser’s Network panel, select **Offline**. Enter `vuejs/core` and put `reader@example.invalid` in the title. Activate **Search** and verify the warning and absence of a GitHub request. Try `token=example` in the description and check the field warning. Remove both examples.
4. Still offline, use the title `Modal loses focus`. Verify that only activating **Search** triggers a failed request and that the editor remains usable. Restore the network setting.
5. Add a numbered list and `**bold**` text. Compare the preview, source, copied text and downloaded file.
6. Test the review preview only. Put `reader@example.invalid` in the description. In **Set up review**, use `https://models.example.invalid/v1/chat/completions` and `demo` for each model. Leave the key blank. Choose **Review requests** and verify that all three bodies omit the email, the flagged field is marked as `withheld` and the Network panel shows no model requests. **Cancel without confirming.** Do not send test data to a real provider.
7. Cancel **Clear drafts** once, then confirm and reload. Check that both drafts and the repository are empty.
