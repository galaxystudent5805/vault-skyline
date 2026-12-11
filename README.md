# Vault Skyline

See your Obsidian vault as a 3D city you can spin around.

- Every **top-level folder** is a skyscraper. Bigger folders are taller.
- Every **note** is a lit window. The more recently you edited it, the brighter it glows.
- Up to **four hologram signs** float around the city with live stats about your vault.
- Optional **Money mode** turns a portfolio file into a skyline. Each holding is a tower, its height is its value, and it is green for a profit or red for a loss.

> **Vault Skyline is a paid plugin.** You need a license key from [Gumroad](https://galaxystudent0.gumroad.com/l/vault-skyline) to use it. Until you enter one, Skyline shows a locked preview of your city.

Works on Windows, Mac and Linux (desktop Obsidian 1.4 or newer). Your computer needs WebGL, which nearly every computer from the last ten years has.

---

## 1. Install

1. Unzip the download. You'll get a folder called `vault-skyline` with `main.js`, `manifest.json` and `styles.css` in it.
2. Open your vault's hidden settings folder:
   - In Obsidian go to **Settings → Community plugins** and click the **folder icon** next to "Installed plugins". This opens `YourVault/.obsidian/plugins`.
   - Can't see `.obsidian`? It's a hidden folder. On Mac press **Cmd + Shift + .** in Finder. On Windows, in File Explorer, go to **View → Show → Hidden items**.
3. Drag the whole `vault-skyline` folder into `plugins`. The path should end up as `YourVault/.obsidian/plugins/vault-skyline/main.js`.
4. Back in Obsidian: **Settings → Community plugins**. If it says "Restricted mode", click **Turn on community plugins**. Then click the **refresh** button and switch **Vault Skyline** on.
5. Click the **building icon** in the left ribbon, or press **Ctrl/Cmd + P** and run **Vault Skyline: Open**.

To update later, replace the three files and restart Obsidian. If you installed it from Community plugins, Obsidian updates it for you.

**Unlock it:** open Skyline, paste the license key from your Gumroad receipt email, and click **Unlock**. You can also do this in **Settings → Vault Skyline → License**. One key works on up to 10 devices.

---

## 2. Getting around

| Do this | What happens |
|---|---|
| Drag | Spin the city |
| Scroll | Zoom in and out |
| Double-click | Reset the camera |
| Hover a tower or window | See the folder or note name and when it was edited |
| Click a tower, window or sign | Read that note in the reader panel without leaving the city |
| Ctrl/Cmd + click | Open the note in a new tab instead |

**The reader panel**
- Links inside the panel open in the panel too, so you can browse your notes from inside the city.
- **Open ↗** opens the note in a normal tab.
- **✕** or **Esc** closes the panel.
- Drag the panel's left edge to make it wider or narrower. Skyline remembers the width.
- The city stops spinning while the panel is open.

## 3. Reading the city

- **Home tower** (centre, gold crown): the notes in your vault's root folder. Clicking it opens your Home note (see Settings).
- **Folder towers**: one per top-level folder, arranged around Home. The tag above each one shows the folder name, the number of notes and how many were edited today (for example `SCHOOL 22 · 9 NEW`).
- **Window colours**:
  - Edited today: brightest gold.
  - Edited this week: warm.
  - Edited this month: dimmer.
  - Older: faint.
- **Flashes**: when you edit or create a note, its window flashes.
- **Background buildings** are scenery that fill out the city. They aren't notes.
- **Top-right counter**: total notes and how many were edited in the last 24 hours.

## 4. The buttons

- **City**: the vault view.
- **Money**: the portfolio view. This button only appears if you turn on Money mode in settings.
- **Sky**: cycles through five skies.
  - **Dusk**: pink sunset.
  - **Night**: dark blue.
  - **Galaxy**: purple nebula with a ringed planet, and windows lit in pink and blue.
  - **Day**: daylight.
  - **Live**: follows your computer's clock, from day to dusk to night.
- **Spin**: turns the slow auto-rotate on or off.
- **Build**: replays the startup animation, where the city rises block by block.
- **?**: opens a short guide inside Skyline.

## 5. Hologram signs

Signs stand on tall masts at the edge of the city and turn slowly so you can read them from any side. Click a sign to open its note. Set them up in **Settings → Vault Skyline → Hologram signs**. Each of the four slots has a type, a colour and an optional title.

| Type | Shows | Clicking opens |
|---|---|---|
| **Vault stats** | Total notes, new this week, folders, links, tags, notes edited in the last 7 days | Your Home note |
| **Today** | Notes edited today, notes created today, your last edit, busiest folder, edit streak in days | The last note you edited |
| **Tasks** | Open `- [ ]` checkboxes across the vault, % done, and the notes with the most open tasks | The note with the most open tasks |
| **Note properties** | The properties (frontmatter) of any note you choose | That note |
| **Off** | Removes the sign. The remaining signs spread out evenly. | |

### Using "Note properties"

This turns any note into a live dashboard. For example, a note called `Budget.md`:

```markdown
---
left: 412
spent: 788
budget: 1200
rent: 600
food: 140
---
```

Then set the sign to:
- **Note**: `Budget.md`
- **Properties**: `left, spent, budget, rent, food`

The sign shows:
- the **first property** as the big number (412);
- the **second property** underneath it ("spent: 788");
- the **rest** as rows.

Leave Properties empty to show all of them. Edit the note, and the sign updates within a couple of seconds. Other ideas: a habit tracker (`streak`, `days_this_month`), a goal (`saved`, `goal`), or a reading log (`books_read`, `pages`).

**Colours**: Automatic picks a colour per type. You can also pick Green, Red, Gold, Purple or Cyan.

## 6. Money mode (optional)

1. **Settings → Vault Skyline → Money mode → Turn on Money mode.**
2. Click **Create example**. This makes `Skyline/holdings.json` in your vault with sample holdings. You can change the path.
3. Open that file and replace the sample with your own holdings. A copy is included in this download as `holdings-example.json`.

```json
{
  "accounts": [
    {
      "name": "Brokerage",
      "holdings": [
        { "symbol": "VOO", "shares": 2, "cost": 900, "price": 520 }
      ]
    },
    {
      "name": "Crypto",
      "holdings": [
        { "symbol": "BTC", "type": "crypto", "shares": 0.01, "cost": 600, "price": 90000 }
      ]
    }
  ]
}
```

What each field means:
- `name`: the account name. Each account becomes its own street.
- `symbol`: the ticker, such as `VOO` or `AAPL`. For crypto, use the coin symbol (`BTC`) and add `"type": "crypto"`.
- `shares`: how many shares you own. Fractions are fine.
- `cost`: the **total** amount you paid for those shares, not the price per share.
- `price`: the latest price **per share**.

How the towers are worked out:
- Value = shares × price
- Profit or loss = value − cost
- Percent change = (value − cost) ÷ cost × 100

Tower height follows value, and colour follows profit or loss. Hover a tower to see its numbers. If an account has a lot of tiny holdings, they're grouped into one `+N` tower.

**Live prices** (optional setting): Skyline fetches current prices from Yahoo Finance (and from Coinbase for crypto) once a minute while Money mode is open. Only your ticker symbols are sent, never your share counts or costs. If prices can't be loaded, Skyline uses the `price` values in your file.

> Money mode is a picture of your own data. It isn't financial advice.

## 7. All settings

**City**

| Setting | What it does | Default |
|---|---|---|
| Hide these folders | Folders to leave out of the city, separated by commas. Hidden folders (starting with `.`) are always left out. | Templates, Attachments |
| Home note | The note the Home tower opens. Leave it empty to use a root note named Home, Index or README. | auto |
| Remove number prefixes | Shows `01 Projects` as `PROJECTS` | on |
| Most folder towers | The maximum number of folder towers. Extra small folders share one "+N more" tower. | 20 |
| City density | How many background buildings: Low, Medium or High | Medium |

**Look and motion**

| Setting | What it does | Default |
|---|---|---|
| Sky | The sky Skyline opens with | Dusk |
| Remember the last sky | Keeps whatever you pick with the Sky button | on |
| Auto spin / Spin speed | Slow rotation when you're not touching it | on, 1× |
| Startup animation | The city builds itself each time it opens | on |
| Tower tags | The name tags above towers | on |
| Note counts on tags | Adds "22 · 9 NEW" to tags | on |
| Clicking opens notes in | Reader panel or New tab | Reader panel |

**Hologram signs**: see section 5. **Money mode**: see section 6.

Changes apply right away to any open Skyline tab.

## 8. Troubleshooting

- **"Vault Skyline needs WebGL"**: turn on hardware acceleration in **Settings → Appearance → Advanced** and restart Obsidian, then update your graphics drivers.
- **A folder is missing**: check that it isn't listed in "Hide these folders" and that it has at least one `.md` note in it.
- **It's slow on an older laptop**: set City density to Low and turn off Auto spin.
- **Too many labels**: turn off Tower tags or Note counts. Labels that would overlap are hidden automatically.
- **Money mode says "No portfolio file"**: the path in settings must match the file exactly, including folders and `.json`.
- **Money mode says "has a mistake"**: the JSON has a typo, usually a missing comma or quote. Paste it into any online JSON checker to find it.
- **A sign says "Pick a note"**: set the note path in that sign's settings.
- **"That key wasn't found"**: copy the whole key from your Gumroad receipt, including the dashes. Can't find the receipt? Gumroad can resend it from gumroad.com/library.
- **"Used on 10 devices"**: email the seller and they can reset your key.
- **Nothing changed after updating the files**: fully quit and reopen Obsidian.

## 9. Privacy

Vault Skyline reads your notes' names, dates, links, tags, tasks and properties so it can draw them. None of that leaves your computer. It only uses the internet for two things:
- **License check:** when you click Unlock, and about every 14 days after that, your license key is sent to Gumroad (api.gumroad.com) to confirm it's valid. If you're offline, Skyline keeps working.
- **Live prices** (off unless you turn it on): your ticker symbols are sent to Yahoo Finance and Coinbase to get prices.

There's no tracking, no analytics and no ads.

## 10. License

Personal use. See `LICENSE.txt`.
