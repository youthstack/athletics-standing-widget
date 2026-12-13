# Athletics Standings Widget - League Config

This branch contains a non-scraping version of the widget. It does not inspect the published spreadsheet HTML or use the Google Sheets API. Each club supplies its published spreadsheet URL and a league-name-to-GID map in the embed code.

## Spreadsheet requirements

- Publish the spreadsheet to the web.
- Use its published base URL, ending in `/pub`, for `data-sheet-url`.
- Each configured league tab must contain the headers `Team`, `Conference`, `Overall Record`, and `Conference Record`.
- The spreadsheet must be publicly accessible for the published CSV requests to work.

To find a tab's GID, select that tab in Google Sheets and copy the number after `gid=` in the browser URL. Repeat for each league tab. The configured league name is the label shown by the widget; keep it in sync with the tab name yourself.

## Integrated script embed

Replace the widget URL, published spreadsheet URL, league names, and GIDs with the club's values. Add or remove entries to match the league tabs.

```html
<script
  src="WIDGET_BASE_URL/basketball-standings.js"
  data-sheet-url="PUBLISHED_SPREADSHEET_URL"
  data-leagues='{"Starter":"123456789","Minor":"234567890","Major":"345678901"}'>
</script>
```

The script loads the widget styles and inserts the standings where the script tag appears.

## Iframe embed

The hosted page accepts the same configuration as query parameters:

```html
<iframe
  src="WIDGET_BASE_URL/?sheet=ENCODED_PUBLISHED_SPREADSHEET_URL&amp;leagues=ENCODED_LEAGUE_JSON"
  title="Basketball standings"
  width="100%"
  height="800">
</iframe>
```

URL-encode the published spreadsheet URL and the JSON league map in the iframe URL. The hosted page can also be opened directly with those query parameters.

## GitHub Pages

Publish this repository with GitHub Pages. Once deployed, replace `WIDGET_BASE_URL` in the embed examples with the repository's Pages URL.
