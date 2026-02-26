# Privacy Policy — Claude Browser Inspector

**Last updated:** February 26, 2026

## Overview

Claude Browser Inspector is a Chrome extension that lets you visually select elements on web pages for use as context when working with Claude AI. This policy explains how the extension handles your data.

## Data Collection

**Claude Browser Inspector does not collect, transmit, or share any personal data.**

## What the Extension Stores

The extension stores the following settings locally using Chrome's `storage.sync` API:

- **Target URLs** — the list of websites where the inspector is active (entered by you)
- **Activation shortcut** — your preferred modifier key combination (e.g., Alt, Ctrl+Shift)
- **Enabled state** — whether the inspector is turned on or off

This data is synced across your Chrome browsers via your Google account (standard Chrome sync behavior). It is never sent to any third-party server.

## How the Extension Works

When you activate the inspector on a matching page, it temporarily highlights DOM elements under your cursor and stores your selected element in a page-level JavaScript variable (`window.__selected`). This data:

- Exists only in the current page's memory
- Is never transmitted anywhere
- Is cleared when you navigate away or refresh the page

## Permissions

- **`storage`** — to save your settings (URLs, shortcut, enabled state)
- **`scripting`** — to inject the element picker into matching pages
- **`tabs`** — to detect when a matching page loads and inject the picker
- **`<all_urls>`** (host permission) — required because you choose which sites to inspect; the extension cannot know your target URLs in advance

## Third Parties

This extension does not communicate with any external servers or third-party services. All functionality is entirely local to your browser.

## Changes

If this policy is updated, the changes will be reflected in this file with an updated date.

## Contact

If you have questions about this policy, please open an issue in the [GitHub repository](https://github.com/anthropics/claude-browser-inspector).
