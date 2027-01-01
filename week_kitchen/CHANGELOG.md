## 0.19.0
- Choosing meals is new: the week is a list of days, and a day opens a full-screen chooser with every meal's picture and whole name, grouped by what you love and what it is made of, with search.
- A day can be a night off. Meals drag between days.
- A meal planned twice is bought twice, and a tick on the shopping list belongs to the meals it was bought for: a later meal needing the same thing puts it back.
- A damaged data file no longer stops the app or gets written over. The last good copy is put back and the damaged one is kept in `backup/`.
- A plan change that could not be saved is kept and tried again.
- Looking at a recipe before its night no longer counts as making it.
- A "Timer done" alert can no longer arrive after it was cleared, and running timers survive a start where their file cannot be read yet.
- Walmart order: things sold singly are counted, and product names show in full. So do recipe names in cook mode.
- Asparagus and other strays are in their proper section.

## 0.18.2
- The dinner sensors come back within about a minute of a Home Assistant restart, instead of up to ten.

## 0.18.1
- A timer's Live Activity is titled with the step alone, so the recipe name no longer pushes it off the edge. The "Timer done" alert still names both.

## 0.18.0
- A running timer is a Live Activity on the phones in `timer_notify`: a countdown on the Lock Screen (and Dynamic Island) that follows added time, goes away when the timer is cancelled, and gives way to the "Timer done" alert. Needs Home Assistant 2026.7 and a current companion app.

## 0.17.1
- Tonight reads properly on a tablet held upright: the numbers and Start cooking stay on one line.

## 0.17.0
- New look: Tonight, Recipes, Plan and Shop are built around the food, on phones and desktops.
- The house bar: Home on the left, the app's own tabs, and Apps on the right, the same in every house app.
- Cook mode fits a phone's width.

## 0.16.0
- `timer_notify` takes `tablet=service`: a phone to alert for any timer started on an iPad, whoever the iPad is signed in as.
- The page marks itself busy while a timer is running or ringing, so a wall tablet's dashboard can stay on Kitchen until it is dismissed.

## 0.15.0
- One grocery list: set the new `grocery_list` option to a Home Assistant to-do list and it stays in step with the shopping list, both ways. Things added by hand join the list and the Walmart order; a tick on either side ticks both.
- Shop: add an item by typing it (when a grocery list is set).

## 0.14.0
- Home goes back to the dashboard page you left (same tab, same place on the page) instead of always opening the top of Home.

## 0.13.4
- Shop: an ingredient is split into two things to buy at " + " or ";" only outside brackets, so a note like "(about 2 carrots + 1 small zucchini)" no longer leaves half a bracket on the list.

## 0.13.3
- Shop: the day bar ends with an Anytime slot for the batch meals that have no day; tap it to put them all on or take them all off.
- With two or more Anytime meals, each one can be picked on its own in a row just under the bar.

## 0.13.2
- Shop: each day in the bar is its own switch: tap a day to put its meals on or take them off the list, any days you like. Days with nothing planned don't respond. (It was a "shop through" range before.)
- `POST api/shop` `pick` takes `keys` (all of a day's meals in one operation).

## 0.13.1
- Shop: each day in the "shop through" bar shows the meal planned for it (the dish, and its name on a wide screen).

## 0.13.0
- Shop: "Walmart order" opens an order sheet. Every item on the list is a line: untick what you already have (the pantry and items already ticked start off and can be turned on), change a count with − / +. "Send N to Walmart" fills the cart with what is left on.
- Tap a product to choose a different one: the saved choices for that item (with photo and price when known), a Walmart search, a pasted product link, or "Don't buy this at Walmart". Choosing one keeps the others.
- The order's on/off and counts stay on this device for two days; Reset clears them. The Walmart card under the list is gone (it all lives in the sheet).
- walmart.json items gain `options`, `img`, `price`.

## 0.12.0
- Shop: "Walmart cart" fills a Walmart cart with every matched, unticked item on the list and its quantity, in one link.
- Items without a Walmart match are listed under the list with Find (a Walmart search) and a box for the product link; Skip marks one as not bought there. Matches can be changed later.
- New `walmart.json` in the data folder (hand-editable: `per` package sizes, fixed `qty`, `link` template) and `POST api/walmart`.

## 0.11.1
- Plan: the recipe box runs down behind the dock, so the plan no longer shows through between them, and the plan's last row always scrolls clear of the box (its height is measured).
- Tonight: the menu button leads the day tabs instead of sitting beside the dish, and the empty space above the tabs is gone.

## 0.11.0
- The plan is a rolling seven days: today and the six after it. There is no week to start; each morning yesterday leaves and a new day appears at the end.
- An empty day offers what that weekday held last week, faded, with a repeat button.
- A meal whose day passes without being opened in cook mode (or marked "We made this") moves to Not made, under Anytime, to drop onto another day. It clears itself seven days after its date.
- Shop: a seven-day bar picks how far ahead to shop ("Through Thu"); the meals in that range make the list.
- New `POST api/week/opened`. week.json gains `notmade` and `past` (kept by the server) and drops `start`.

## 0.10.1
- Fix: "Start a new week" on a week the app had rolled forward from last week started the plan seven days late, so the dashboard's dinner tile showed nothing all week. It now starts this week.

## 0.10.0
- Plan: the recipe tray folds to a handle on a phone; tap it to open. The how-to sentence and the footer note are gone.
- Shop: the list comes first. The meals sit under it as one row of dish pictures (tap to include or skip), and Uncheck all moved to the foot of the list.
- Tonight: the week's tabs wrap to two lines instead of clipping the name.
- Recipes: the heart sits on the picture; "Not cooked yet" is no longer printed.

## 0.9.0
- On a wide screen the menu button opens the house drawer: Skylight's sidebar, with the house apps and their hints, the current app marked, and "Home Assistant" last for HA's own sidebar. On a phone, or in a browser where Skylight has never been opened, it opens HA's sidebar as before.

## 0.8.0
- When Home Assistant is set to always hide its sidebar (Profile, per browser), the page draws its own menu button at every width and HA's bar goes away, as on a phone. The menu button opens the sidebar as a drawer.

## 0.7.0
- On phones the tab bar is the floating house dock that every house app shares with Skylight. A Home button leads it and goes back to Skylight in the same Home Assistant window.

## 0.6.0
- Dish art lives in `www/dish.js`, shared by the page and the server. The dashboard sensors now carry the finished picture (`svg`), so a new meal's art shows on the dashboard with no other change.
- New `sensor.week_kitchen_tomorrow` (tomorrow's dish and picture). `sensor.week_kitchen_tonight` drops `art` for `svg`.
- A week whose seven days are over moves forward onto the same weekdays, shopping list included. Planning on Sunday without "Start a new week" used to leave the meals on last week's dates, so "tonight" found nothing.

## 0.5.1
- Fix: the dinner sensor stopped updating in 0.5.0 (the app's date formatting depended on locale data the image does not ship).

## 0.5.0
- Fix: "tonight" followed the app's UTC clock, so from early evening the dinner sensor already showed tomorrow's meal. It now uses Home Assistant's time zone.
- `sensor.week_kitchen_tonight` carries what a dashboard tile needs to draw the dish: the recipe's `art`, `cooked` (made today), `tomorrow` (name, short, time, art) and `planned` (dated nights in the next seven days).
- Tapping "We made this" updates the sensor straight away.

## 0.4.0
- On a phone inside the Home Assistant app, HA's own top bar goes away. A menu button beside each page's title opens the sidebar, and the page fills in behind the status bar. Tablets and computers keep HA's bar and sidebar.

## 0.3.0
- New look shared with the other house apps: one font (Inter), cards drawn as fills instead of outlines, softer dark palette.
- On phones the tabs move to a bottom bar with icons, and the brand header gives way to each view's own title.
- Tonight is one card: the dish on top, Start cooking full width, Love and Made it underneath.
- Recipes show two across on a phone; tap the picture to open.
- Planned nights are rows on the day, not cards inside it, and long names wrap instead of being cut off.

## 0.2.4
- The Kitchen sidebar panel shows for non-admin users too (`panel_admin: false`).

## 0.2.3
- Fix: on phones the page was wider than the screen (tabs, title and tagline cut off at the right edge).
- Timers on phones are slim single rows, soonest first, so several running at once no longer cover the recipe.

## 0.2.2
- The heat card no longer shows one recipe's oven note on every recipe: oven hints are generic, and a step can carry its own `hint`.

## 0.2.1
- Read the Supervisor token from s6's container environment too, so timer pushes and the tonight sensor switch on.

## 0.2.0
- Phone-first: tonight's recipe leads, the week is a swipeable strip, tabs fit one row; cook mode puts the timer and heat above the fold.
- "We made this" on every recipe (undoable), so suggestions and "Made N days ago" stay true without finishing cook mode.
- The shopping list is shared between devices; each tap is applied on its own so two shoppers never overwrite each other. "Uncheck all" asks for a second tap.
- Timers are held by the server: they survive reloads, show on every device, and can push a time-sensitive notification (`timer_notify`).
- A week-plan save built on an outdated plan is refused and the page reloads the latest, instead of silently overwriting the other phone's change.
- Cook mode keeps the screen awake by itself.
- Shopping list: red bell pepper is produce (was filed under pantry); full-fat and plain oat milk merge; plural counts read as plurals.
- New `sensor.week_kitchen_tonight` (`tonight_sensor`).

## 0.1.1
- Map `/media` as well as `/share`, so a network-storage mount added with usage *Media* works (`data_dir: /media/<name>`).

## 0.1.0
- First release: recipe box, week planner, shopping list and cook mode served over ingress, stored as JSON files in `data_dir`.
