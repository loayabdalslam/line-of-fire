<div align="center">

# LINE OF FIRE

**A 24/7 multiplayer war that runs in your browser.**
Two armies, 64 soldiers, tanks, helicopters and buildings that come down.

[![Node](https://img.shields.io/badge/node-%E2%89%A5%2020-3c873a)](https://nodejs.org)
[![Three.js](https://img.shields.io/badge/three.js-0.188-000000)](https://threejs.org)
[![WebSocket](https://img.shields.io/badge/netcode-authoritative%2030%20Hz-e2a33c)](#how-it-works)
[![Build](https://img.shields.io/badge/build%20step-none-5aa9e6)](#quick-start)

[![Watch the launch film](docs/trailer.gif)](docs/trailer.mp4)

**[Watch the launch film](docs/trailer.mp4)** · [Download in 1080p60](../../releases/latest) · [Play it](#quick-start) · [Controls](#controls)

</div>

---

## The war

The server never stops the battle. When one side wins, the next battle starts on the same map. AI soldiers hold every empty place, so there is always a front line, and each of them makes room when a real player joins.

| | |
|---|---|
| **64 soldiers** | 32 per army, players and AI together |
| **2 x 2 km map** | City, factory, airfield, rail station, port, market and villages |
| **9 points** | Hold more than the enemy to drain their 500 tickets |
| **5 classes** | Assault, Medic, Engineer, Support, Sniper |
| **10 primary weapons** | 4 issued with your class, 6 to buy with what you earn |
| **6 vehicles** | Tank, Humvee, troop truck, ambulance, attack helicopter, Black Hawk |

## Screenshots

<table>
<tr>
<td width="50%"><img src="docs/screenshots/charge.jpg" alt="Infantry and tanks charge down a street under a helicopter"><br><b>One front.</b> Infantry, armor and air together.</td>
<td width="50%"><img src="docs/screenshots/helicopters.jpg" alt="An attack helicopter and a Black Hawk take off"><br><b>Take the sky.</b> Rockets, nose cannon, door guns.</td>
</tr>
<tr>
<td><img src="docs/screenshots/infantry.jpg" alt="First-person rifle fight with the game interface"><br><b>Fight on foot.</b> First or third person.</td>
<td><img src="docs/screenshots/sniper.jpg" alt="View through a sniper scope"><br><b>Lead the shot.</b> 4x, 8x and 12x scope with bullet drop.</td>
</tr>
<tr>
<td><img src="docs/screenshots/breach.jpg" alt="Soldiers enter a building through a blown-out wall"><br><b>Break any wall.</b> Take out enough and the building falls.</td>
<td><img src="docs/screenshots/rescue.jpg" alt="A medic carries a wounded soldier to an ambulance"><br><b>Bring them home.</b> Revive, carry, evacuate.</td>
</tr>
<tr>
<td><img src="docs/screenshots/armor.jpg" alt="A tank advances through the city"><br><b>Drive the armor.</b> 120 mm cannon and a .50 gunner.</td>
<td><img src="docs/screenshots/parachutes.jpg" alt="Three soldiers descend over the city by parachute"><br><b>Bail out.</b> A burning helicopter is not the end.</td>
</tr>
</table>

<details>
<summary><b>More screenshots</b></summary>
<br>

| | |
|---|---|
| ![Weapon store](docs/screenshots/store.jpg) | ![Deployment map](docs/screenshots/map.jpg) |
| ![Rocket run from a helicopter](docs/screenshots/rocket-run.jpg) | ![Helicopter door gunner](docs/screenshots/door-gunner.jpg) |
| ![Helicopter shot down](docs/screenshots/shot-down.jpg) | ![The city from above](docs/screenshots/city.jpg) |
| ![Humvee with a gunner](docs/screenshots/humvee.jpg) | ![Attack helicopter overhead](docs/screenshots/gunship.jpg) |

</details>

## Quick start

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone https://github.com/loayabdalslam/line-of-fire.git
cd line-of-fire
npm install
npm start
```

Open **http://localhost:8080**, choose a callsign and join. Friends on the same network can join at `http://<your-ip>:8080`.

| Setting (environment variable) | Default | |
|---|---|---|
| `PORT` | `8080` | Server port |
| `TEAM_SIZE` | `32` | Soldiers per army, up to 40 |
| `MAX_PLAYERS` | `48` | Real players allowed at once |
| `DATA_DIR` | `data` | Where the war and player careers are saved |

A recent desktop browser and a dedicated graphics card are recommended. The join screen has Low, Medium and High graphics.

## Controls

| Key | Action | Key | Action |
|---|---|---|---|
| `W` `A` `S` `D` | Move, drive | `E` | Get in or out, hold to revive |
| `Shift` | Sprint, hold breath | `G` | Carry wounded, drag body, drop |
| `Space` | Jump, brake | `R` | Reload |
| `C` / `Z` | Crouch / prone | `1` - `4` | Weapon or vehicle seat |
| Left / right mouse | Fire / aim | `V` | First or third person |
| Wheel | Scope zoom | `T` | Chat |
| `Tab` / `M` | Scoreboard / map | | |

**Helicopter:** `Space` climbs and `C` descends, `W` `A` `S` `D` tilt, the nose follows the mouse, and the wheel or `R` switches guns.

## Classes

| Class | Carries | Best at |
|---|---|---|
| **Assault** | M4, grenade launcher, grenades | Opening walls |
| **Medic** | MP5, medkits, grenades | Reviving three times faster |
| **Engineer** | MP5, RPG-7, repair kit | Destroying armor, repairing yours |
| **Support** | M249, ammo boxes, grenades | Holding a street |
| **Sniper** | M24, grenades, ammo boxes | Long range |

Kills, rescues and captures earn money for the store: AK-47, G36C, HK416, Remington 870, VSS and Barrett .50.

## How it works

- **The server decides everything.** It simulates at 30 Hz and sends compact binary snapshots at 15 Hz. In the two-player network test one player receives about 43 KB/s.
- **Your own movement is instant.** Browser and server run the same movement code from `shared/`, so prediction matches the server.
- **Hits are fair.** The server rewinds other soldiers to what you saw when you fired. Bullets have speed and drop.
- **Destruction is structural.** Buildings are made of walls, slabs and stairs. Lose enough walls and the floors above come down.
- **Rendering is Three.js without a build step:** instanced geometry, puddle reflections, volumetric light, bloom and color grading.

```
client/   renderer, interface, audio, effects, models
server/   HTTP and WebSocket server, game rules, AI soldiers, saves
shared/   world, physics, protocol and settings used by both sides
test/     game rules, helicopters and a real network test
film/     the rig that filmed the trailer inside the game
```

Run the tests with `npm test`.

## The launch film

The trailer is made with the game: a hidden browser runs the real client and server with a controlled clock and records picture and sound frame by frame. The scenes are staged with a free camera. The score is original and synthesized in Python. See [film/README.md](film/README.md) to rebuild it.

## Credits

Models and sounds come from artists who share their work under CC0 and Creative Commons Attribution. The full list is in [client/assets/CREDITS.md](client/assets/CREDITS.md). Keep that file with the game and with any video of it.

Built with [three.js](https://threejs.org), [ws](https://github.com/websockets/ws) and the [Cairo](https://fonts.google.com/specimen/Cairo) typeface.
