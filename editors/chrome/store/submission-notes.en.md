# Jiku for GitHub submission notes

Suggested answers for the publisher. Check them against the release ZIP and the current [privacy policy](privacy.md) before certifying.

| Dashboard field | Suggested wording |
| --- | --- |
| Single purpose | Help GitHub users read and review .jiku specifications in file and pull request views. |
| Site access justification | GitHub can navigate from a directory to a file or pull request without reloading the page. The content script runs on https://github.com/* to detect these transitions, add the Jiku controls, and read the selected specification or diff. |
| Remote code | No. JavaScript and the Jiku WebAssembly engine are bundled with the extension. The worker loads the packaged WASM module. Responses from GitHub supply data for rendering and are never executed as code. |
| Data handling | The extension processes GitHub page content, file paths, revision IDs and specification text locally. When necessary, a user action requests full revisions from github.com using the existing session. The extension has no analytics service or persistent data store. |

## Instructions for the reviewer

1. Open https://github.com/Accel-Hack/jiku/blob/main/examples/verify-quickstart.en.jiku in Chrome. No separate extension account or API key is needed.
2. Select **Jiku** next to **Code** and **Blame**. Check the shipping fee table and the order and payment diagram. Select **Code** to see the original text again.
3. Open https://github.com/Accel-Hack/jiku/pull/222/changes and find `editors/chrome/store/shipping.jiku`. Expand the file if it is collapsed.
4. Select **Jiku preview**. A standard order under $50 has a $5 fee. Press Esc, select **Jiku diff** and check that the two new sections are marked as added. Press Esc again to return to GitHub.

## Before sending

- Check both public links while signed out. If GitHub hides the diff, expand [shipping.jiku](shipping.jiku) under **Changes** or **Files changed**.
- Use the published policy URL once it is publicly accessible. Review data-use categories and certifications separately.
- Use sample data only. Do not include a private repository URL or credentials.
