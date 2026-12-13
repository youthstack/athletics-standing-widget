# Basketball Standings Widget

An embeddable standings widget that discovers league tabs in a publicly published Google spreadsheet and displays their standings. It reads the published spreadsheet HTML to find tab names and GIDs, then loads each tab's published CSV data.

## Spreadsheet setup

1. Publish the entire spreadsheet to the web, with its sheet tabs visible.
2. Copy the published spreadsheet URL ending in `/pub` or `/pubhtml`.
3. Ensure each league tab includes the headers `Team`, `Conference`, `Overall Record`, and `Conference Record`.

The widget ignores tabs that do not contain the standings headers. Team records should use `wins-losses` or `wins-losses-ties` format, such as `4-2` or `3-1-1`. The spreadsheet must be publicly accessible; do not include private information.

## Embed options

Replace `WIDGET_BASE_URL` with this repository's GitHub Pages URL and `PUBLISHED_SPREADSHEET_URL` with the published spreadsheet URL.

### Integrated script

```html
<script
  src="WIDGET_BASE_URL/basketball-standings.js"
  data-sheet-url="PUBLISHED_SPREADSHEET_URL">
</script>
```

The script loads the widget styles and inserts the standings where the script tag appears.

### Iframe

URL-encode the published spreadsheet URL for the `sheet` parameter:

```html
<iframe
  src="WIDGET_BASE_URL/?sheet=ENCODED_PUBLISHED_SPREADSHEET_URL"
  title="Basketball standings"
  width="100%"
  height="800">
</iframe>
```

The hosted page can also be opened directly with the `?sheet=ENCODED_PUBLISHED_SPREADSHEET_URL` parameter.

## How tab discovery works

The widget requests the spreadsheet's published HTML page and parses the inline tab initializer for each tab's displayed name, page URL, and GID. It then requests that tab's CSV. It refreshes tab discovery and standings every five minutes. No league names, GIDs, API key, or server configuration are required from the club.

## Limitations

- Tab discovery depends on the structure of Google's published HTML, which Google may change.
- The browser must be allowed to read the published HTML and CSV endpoints cross-origin. A page that opens in a browser or displays in an iframe may still block JavaScript from reading it.
- If Google changes the published page markup or blocks cross-origin reads, the widget displays an error. For a manually configured alternative, see the [`league-config` branch](https://github.com/youthstack/athletics-standing-widget/tree/league-config).
- This is a client-side widget and only works with publicly published spreadsheets.
