# Submit Jiku for GitHub to the Chrome Web Store

[English](README.en.md) · [日本語](README.jp.md) · [Developer Dashboard](https://chrome.google.com/webstore/devconsole)

| Task | Dashboard action |
| --- | --- |
| First submission | Select the publisher, choose **New item** and upload the extension ZIP. |
| Change code or bundled files | Open **Jiku for GitHub** → **Package** → **Upload new package**. Keep the existing item ID. |
| Change listing text or images only | Edit **Store listing** on the existing item. No package upload is necessary. |
| Review pending | Monitor the item status and developer email. Submission, approval and publication are separate stages. |

## 1. Prepare the publisher account

- [ ] For a new publisher, [register as a developer](https://developer.chrome.com/docs/webstore/register), pay the registration fee and enable Google Account 2-Step Verification.
- [ ] Check the publisher, account permissions and contact email. Follow dashboard prompts for any identity, organization or trader verification.
- [ ] Submit any requested proof directly to Google. Keep identity documents, payment details, credentials and private repository data out of Git.

## 2. Build the package

Run these commands from the repository root with the Bun version in [package.json](../../../package.json), Node.js 22 or later and Chrome. For Chromium, set `CHROME_PATH` to its executable.

```sh
bun install --frozen-lockfile
bun run typecheck
bun run test:chrome
unzip -t .work/release/jiku-chrome.zip
unzip -p .work/release/jiku-chrome.zip manifest.json
```

`bun run test:chrome` calls `bun run pack:chrome` and tests the packaged extension with a simulated message channel. For a build alone, run `bun run pack:chrome`.

| Check | Expected result |
| --- | --- |
| Upload | `.work/release/jiku-chrome.zip` contains `manifest.json` at its root. Confirm Manifest V3, name and version. Keep listing images and text outside this ZIP. |
| Version | The [build script](../../../scripts/build-chrome.ts) appends a fourth component to the engine version. Increment it for extension-only changes. Confirm the result exceeds the last uploaded version in the dashboard. |
| Browser | Enable Developer mode at `chrome://extensions` and load the extracted directory. When updating, reload the extension and GitHub tab. Run the checks below. |

## 3. Fill in the listing

Upload the files individually under **Store listing**. The category and language below are examples. Check the dashboard’s required fields and [image guidelines](https://developer.chrome.com/docs/webstore/images) before submitting.

| Field | Material |
| --- | --- |
| Name and summary | `name` and `description` in [manifest.json](../manifest.json). Rebuild if either changes. |
| Category / Language / Description | Tools / English / [English copy](description-en.txt). Use the [Japanese copy](description-ja.txt) when the Japanese listing is enabled. |
| Store icon | [icon.png](../icon.png) · 128 × 128 px |
| Screenshots | 1–5 images at 1280 × 800 or 640 × 400 px. JPEG or 24-bit PNG without alpha. The [five English examples](screenshots/) are 1280 × 800. |
| Small promo tile | [440 × 280 px PNG](promo-440x280.png) for the separate tile field |
| Homepage and support | [Jiku website](https://jiku-lang.com/) · [GitHub Issues](https://github.com/Accel-Hack/jiku/issues) |

If the dashboard reports an incorrect image size, download the original PNG from `screenshots/`. The store icon, promo tile and resized GitHub thumbnails have different dimensions.

## 4. Complete the privacy disclosures

Check **Privacy practices** against the build being submitted. [Submission notes](submission-notes.en.md) contains suggested wording and reviewer instructions.

| Field | What to check |
| --- | --- |
| Single purpose | Preview .jiku specifications and review their changes on github.com. |
| Site access | The content script matches `https://github.com/*` to handle in-page navigation and add controls on supported file, Blame and PR views. |
| Remote code | This build packages JavaScript and WebAssembly in the ZIP. It treats GitHub responses as data. |
| Data use and certifications | Review file content, paths, commit identifiers and requests to GitHub. Answer the data categories, purposes and limited-use certifications according to the implementation. |
| Privacy policy | Have the publisher review the [policy text](privacy.md). After merge, verify the [public URL](https://github.com/Accel-Hack/jiku/blob/main/editors/chrome/store/privacy.md) while signed out before entering it in the dashboard. |

## 5. Test, submit and publish

1. Open the [public example](https://github.com/Accel-Hack/jiku/blob/main/examples/verify-quickstart.en.jiku). Choose **Jiku**, check the table and state diagram, then switch back to **Code** and **Blame**.
2. Expand [shipping.jiku](shipping.jiku) in [public PR #222](https://github.com/Accel-Hack/jiku/pull/222/changes). Check **Jiku preview** for shipping fees and **Jiku diff** for added blocks. Press Esc to return. Include the PR URL in the reviewer instructions.
3. Check pricing, visibility and regions in **Distribution**. Resolve dashboard warnings, choose automatic or deferred publication and confirm **Submit for review**.
4. Record the item ID, version, commit, submission date, publication setting and review result in the release log. For deferred publication, select **Publish** after approval.
5. If rejected, address the review findings and resubmit the same item. After publication, install from the store and repeat the file and PR checks.

[First publication](https://developer.chrome.com/docs/webstore/publish) · [Listing](https://developer.chrome.com/docs/webstore/cws-dashboard-listing) · [Privacy](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) · [Updates](https://developer.chrome.com/docs/webstore/update)
