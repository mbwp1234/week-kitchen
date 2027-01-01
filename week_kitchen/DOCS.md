# Week Kitchen

A weekly meal planner that lives in the Home Assistant sidebar. Recipes, the week plan and
the page's settings are plain JSON files in `data_dir`, so anything that can write a file
(you, a script, an assistant with access to the folder) can add or edit recipes.

## Setup

1. **Settings → System → Storage → Add network storage**: usage *Share*, name `recipes`.
   It appears at `/share/recipes`. A *Media* mount works too, at `/media/<name>`; set `data_dir` to match.
2. Install and start the app, then open **Kitchen** in the sidebar.
   Every Home Assistant user sees it, admin or not. If someone still doesn't, it may be hidden in their sidebar: long-press the HA title to edit the sidebar.

## Data folder

```
data_dir/
  settings.json          optional: { "title", "accent", "tagline", "kid", "scoop" }
  week.json              written by the planner
  shop.json              the shared shopping list (picks and checkmarks) for the planned week
  timers.json            running kitchen timers
  walmart.json           optional: list item -> the Walmart product you buy (see below)
  backup/                last good copy of each file above, and any damaged one that was replaced
  recipes/<id>.json      one recipe per file; <id> is lowercase letters, digits, - and _
```

A recipe: `name`, `short`, `serves`, `time`, `gear`, `ing[]`, `steps[]` (`h` title, `x` HTML
text, `heat` H/MH/M/ML/L/OFF/O350/O400/O425, `hint` (optional line under the heat gauge, for this step only), `t` timer seconds, `kid` true for the "scoop a
portion" step), plus optional `kid` (note), `warn`, `leftovers`, `art`, `loved`, `lastCooked`.

`art` is drawn by `www/dish.js` (shapes in `SHAPE`, whole-plate pictures in `HEROES`). Add new shapes there: the page and the dashboard sensors both draw from that one file.

The page may only change `loved` and `lastCooked` on a recipe, and may rewrite `week.json`.
Recipe content is edited in the files. Changes made to the files show up within a few seconds.

## Walmart cart

The shopping list can fill a Walmart cart in one tap. `walmart.json` maps each list item (by its
key, the lowercase singular name the list merges on) to a Walmart item number, the digits at the
end of a `walmart.com/ip/...` link:

```json
{ "items": {
    "creamy peanut butter": { "id": "10315479", "name": "Great Value Creamy Peanut Butter, 40 oz" },
    "egg": { "id": "172844767", "per": { "each": 18 } },
    "oat milk": { "id": "911697164", "qty": 1 },
    "salt": { "skip": true } } }
```

`per` is one package's size in the list's own units (`each` for a plain count), so 24 eggs at 18 a
carton is 2; `qty` fixes the count; anything else is one. `skip` marks an item not bought there.
`options` (each `{ id, name, img?, price?, out? }`) are the products offered when you tap an item
to change it; `img` must be a `walmartimages.com` URL. Choosing another product keeps the old one
in `options`.

"Walmart order" on the shopping list opens the order sheet: untick what you have (pantry and
ticked items start off), adjust counts, pick products, then "Send". Those choices are kept on the
device for two days. Items with no product are listed there to choose one, so the map fills in as
new meals appear.

The cart link (`https://affil.walmart.com/cart/addToCart?items=<id>|<qty>,...`) is undocumented;
if Walmart changes it, set `"link"` in the file to a new template with `{items}` in it. An item
that is out of stock arrives in the cart marked unavailable, so look the cart over before checkout.

Two people can use it at once. The shopping list is shared and every tap is applied on its own,
so ticks from two phones both land. A week-plan save that was built on an older plan (the other
phone saved, or `week.json` was edited) is refused, and the page reloads the latest plan.

## Options

| Option | Default | |
|---|---|---|
| `data_dir` | `/share/recipes` | Where the files live |
| `timer_notify` | `[]` | Push a notification when a timer finishes. Each entry is a notify service (`mobile_app_my_phone`), sent for every timer, or `who=service`, sent only for timers that person started. `who` is matched against the Home Assistant user's id, login name or display name. Pushes are time-sensitive, so they ring through Focus and a locked screen, and are cleared when the timer is dismissed. `tablet=service` is sent for every timer started on an iPad. While a timer runs, the same phones show it as a Live Activity with a countdown. |
| `tonight_sensor` | `true` | Keep `sensor.week_kitchen_tonight` set to tonight's planned dinner (attributes: `recipe`, `short`, `time`, `week`). |
| `grocery_list` | *(empty)* | A Home Assistant to-do list (`todo.my_groceries`) to keep in step with the shopping list. What the planned meals need is added to it, what people add to it by hand joins the shopping list and the Walmart order, and a tick on either side ticks both. Pantry basics are not added. Things you added by hand are ticked off, never deleted. |

Timers live on the server: they survive a reload, show on every open device, and ring there.
Cook mode keeps the screen awake while it is open.

Access is through Home Assistant ingress only; the app opens no port.
