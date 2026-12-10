# iPhone widget

A home-screen and lock-screen widget showing Kyle Schwarber's batting average
over his last ten games, next to his season average. It uses the same public
MLB Stats API and the same math as the dashboard. It runs in
[Scriptable](https://apps.apple.com/app/scriptable/id1405459188), a free iOS
app for JavaScript widgets, so it needs no Mac, no Xcode and no Apple developer
account.

![Widget preview in light and dark mode, at every size](../docs/widget-preview.png)

*The preview uses the synthetic test fixture, not real stats.*

## Install (about two minutes)

1. Install **Scriptable** from the App Store.
2. Open [`schwarber-widget.js`](schwarber-widget.js) on your iPhone. On GitHub,
   tap **Raw**, select all the text and copy it.
3. In Scriptable, tap **+**, paste the code, then tap the title at the top and
   name the script *Schwarber*. Tap **Done**.
4. Tap the script once to run it. A preview of the medium widget opens, which
   confirms it can reach the MLB API.
5. Go to the home screen, long-press an empty area, tap **Edit → Add Widget**,
   choose **Scriptable**, pick a size and tap **Add Widget**.
6. Long-press the new widget, tap **Edit Widget**, and set **Script** to
   *Schwarber*.

For the lock screen, long-press the lock screen, tap **Customize → Lock
Screen**, tap the widget area, add **Scriptable**, then tap the widget to choose
the *Schwarber* script.

## Sizes

| Size | Shows |
| --- | --- |
| Small | Window average, hits-for-at-bats, season average, the difference in points |
| Medium | The above plus per-game bars (light = at-bats, solid = hits) and the last game |
| Large | The above plus the last six games, line by line |
| Lock screen: inline | `Schwarber L10 .324` |
| Lock screen: circular | The average, with `L10` under it |
| Lock screen: rectangular | Average, hits-for-at-bats and season average |

## Options

Set them in **Edit Widget → Parameter**:

| Parameter | Effect |
| --- | --- |
| *(blank)* | Last 10 regular-season games |
| `15` | Last 15 games. Any number from 1 to 50 |
| `P` or `10 P` | Postseason games instead of the regular season |

Each widget has its own parameter, so you can place a last-5 widget next to a
last-25 widget.

To open your Posit Connect dashboard when the widget is tapped, paste its URL
into `DASHBOARD_URL` near the top of the script.

## Behaviour

- **Refresh:** iOS decides when widgets refresh. The script asks for every 30
  minutes, but in practice updates come every 15 to 60 minutes. To refresh
  immediately, open Scriptable and run the script.
- **Offline:** each successful fetch is cached on the phone. If the API cannot
  be reached, the widget shows the last good numbers, marked *Offline · as of*
  with the time. With no cached copy, it says it couldn't reach the API.
- **Off-season and early season:** until March the widget shows the season just
  finished. Early in a season it fills the window from the previous season, as
  the dashboard does.
- **The numbers:** the window average is total hits divided by total at-bats,
  rounded half up to three places. The difference from the season average
  ("▲ 8 pts") is in thousandths of a point, worked out from the two rounded
  figures shown.

## Development

The script runs in Node against a mock of Scriptable's API, with the same
offline fixture the Python tests use:

```bash
node --test tests/widget/*.test.mjs          # tests
node tests/widget/render.mjs preview.html    # approximate HTML preview
```

The preview is laid out with HTML flexbox, not iOS, so treat it as a check for
overflow and readability rather than an exact rendering.
