# Historical scenario notes

These are historically inspired RTS missions. Terrain, distances, army sizes, chronology and unit roles are adapted to Simple Wars. Tactical outcomes are player-driven. The game has no aircraft or minefield simulation: Midway abstracts air groups with its existing unit archetypes, and El Alamein represents defensive belts with forts. Normandy landing infantry uses marine rules to model landing craft; ordinary armor begins on supplied dry land.

## Era battles

Six battles for each older era, built by `scripts/era-battles.js`: attacks, defences and, at Salamis and Trafalgar, a fleet action. Each is fought with its era's own troops: hoplites, men-at-arms or line infantry; cavalry, mounted men-at-arms or dragoons; skirmishers with javelins, rangers with bows or chasseurs; chariots, knights or heavy horse; triremes. The armies start at their authored strength (`mission.fullStartingArmy`) and keep their names. Every side has the gold to pay its upkeep and recruits with limited manpower; in the attacks the defenders raise a quarter of their towns' usual manpower (`mission.enemyManpowerRate`). Scripted waves stand for the formations of the day. The shop sells each one only to a player who owns that era's army as well as the gold.

Where one side fought on two fronts at once (Darius and Bessus at Gaugamela, Vercingetorix and the relief army at Alesia, Model and Hoth at Kursk), it is still one enemy: one general, one colour, one treasury. Its wings are lists of units (`mission.groups`), and the scripted events order and reinforce one wing at a time.

- **Gaugamela: Alexander Charges — 1 October 331 BCE (ancient, attack).** Capture Darius's camp. Scythed chariots charge the phalanx; Bessus rides around the right; when Mazaeus attacks the left, the Persian line swings onto the Bumodus ford and a gap opens in front of the camp. [Livius on Gaugamela](https://www.livius.org/articles/battle/gaugamela-331-bce/).
- **Thermopylae: The Hot Gates — 480 BCE (ancient, defence).** Hold the Hot Gates for five minutes. The coast road narrows to four cells between the Malian Gulf and the Kallidromos cliffs; Persian ships shoot from the gulf; the Anopaia path brings a column down behind the pass. The historical battle ended in Greek defeat; a win here is a successful delaying action. [Herodotus on Thermopylae, translated extracts](https://www.livius.org/sources/content/herodotus/herodotus-on-thermopylae/).
- **Salamis: The Narrow Strait — September 480 BCE (ancient, fleet).** Sink the Persian fleet. The strait between Salamis and Attica is six or seven cells wide; the Persian squadrons crowd in from the Saronic Gulf past Psyttaleia, an Egyptian squadron comes down the western channel behind the Greeks, and the Aeginetans wait at the mouth of the strait. Persian archers watch from the Attic shore. Ship counters stand for squadrons. [Livius on Salamis](https://www.livius.org/articles/battle/salamis-480-bce/).
- **Cannae: The Double Envelopment — 2 August 216 BCE (ancient, defence).** Hold Cannae for five minutes. The legions, packed deep, drive at Hannibal's crescent of Gauls and Spaniards; the Libyans wait on the flanks, Hasdrubal's horse beats the Roman cavalry along the Aufidus, and the Numidians come back to close the trap. Holding the town stands for keeping the centre from breaking. [Battle of Cannae](https://en.wikipedia.org/wiki/Battle_of_Cannae).
- **Marathon: The Charge — 490 BCE (ancient, attack).** Capture the Persian camp and Schinias beach. The plain lies between Mount Agrieliki, where the Athenians camp at the Herakleion, and the curving bay; the Great Marsh is behind Schinias beach, and the dry Charadra crosses the middle. The Athenian centre is thin and the wings deep; the Persian and Saka centre pushes it back, the wings close in, and the fleet finally sails for Athens. [Battle of Marathon](https://en.wikipedia.org/wiki/Battle_of_Marathon).
- **Alesia: The Double Ring — September 52 BCE (ancient, defence).** Hold Caesar's camp and the Mont Réa camp for five minutes. Mont Auxois lies between the Ose and the Oze, with the plain of Les Laumes along the Brenne. Caesar's two lines are a band of Roman ground with forts, between Vercingetorix inside and the relief army outside, which is one enemy with two wings. The relief cavalry fights on the plain, a night attack crosses it, and Vercassivellaunus strikes Mont Réa while Vercingetorix attacks from inside; Labienus and Caesar's cavalry come to the rescue. The legions are named after Caesar's legates. [Battle of Alesia](https://en.wikipedia.org/wiki/Battle_of_Alesia).
- **Hastings: Senlac Ridge — 14 October 1066 (medieval, attack).** Capture Senlac ridge and Caldbec Hill. The housecarls hold the crest behind a shield wall; the fyrd on the English right breaks ranks to chase the Normans down the slope. [English Heritage battlefield history](https://www.english-heritage.org.uk/visit/places/1066-battle-of-hastings-abbey-and-battlefield/history-and-stories/what-happened-battle-hastings/).
- **Agincourt: The Muddy Field — 25 October 1415 (medieval, defence).** Hold Maisoncelle for five minutes. A ploughed, rain-soaked field narrows between Agincourt and Tramecourt woods to the English line on a low rise behind its stakes; French knights and men-at-arms wade through the mud under the longbows, and riders raid the baggage. [Britannica](https://www.britannica.com/event/Battle-of-Agincourt).
- **Stirling Bridge: Catch Them Crossing — 11 September 1297 (medieval, attack).** Capture Stirling and the English camp. The English must cross the Forth by one narrow bridge onto a causeway through the carse; the Scots charge down from the Abbey Craig when the vanguard is over, and Scots horse can ride round by the ford at Drip upstream. The bridge is a real bridge on the map. [Battle of Stirling Bridge](https://en.wikipedia.org/wiki/Battle_of_Stirling_Bridge).
- **Hattin: The Springs — 4 July 1187 (medieval, defence).** Hold Kafr Hattin and Tiberias for five minutes as Saladin, between the thirsty crusader army and the water. Count Raymond charges for the lake, the king's foot gathers on the Horns of Hattin, and the knights make their last charges. Thirst and the brush fires appear in the briefings only. [Battle of Hattin](https://en.wikipedia.org/wiki/Battle_of_Hattin).
- **Orléans: The Tourelles — 4–8 May 1429 (medieval, attack).** Capture Saint-Loup and Les Tourelles. Orléans is on the north bank of the Loire with one bridge to the Tourelles; English bastilles ring the city, with Talbot's field army at Saint-Laurent as the enemy's second wing. The French take Saint-Loup, cross by boat at the island upstream, storm the south-bank forts and attack the Tourelles from both ends while Joan, wounded, fights on. Joan of Arc is the French general. [Siege of Orléans](https://en.wikipedia.org/wiki/Siege_of_Orl%C3%A9ans).
- **Grunwald: The Great Banner — 15 July 1410 (medieval, attack).** Capture the Teutonic camp and Stębark. Open fields between Grunwald, Stębark and Łodwigowo, the Order on a low rise, the allied army coming out of the woods by Lake Łubień. Wallenrode's wing charges and drives off the Lithuanians while the Smolensk banners hold, the Great Banner of Kraków falls and is retaken, Jungingen leads his last reserve against the king, and Vytautas returns. [Battle of Grunwald](https://en.wikipedia.org/wiki/Battle_of_Grunwald).
- **Austerlitz: The Pratzen Heights — 2 December 1805 (Napoleonic, attack).** Seize the Pratzen Heights, then take Austerlitz. The Allied southern column leaves the plateau for Telnitz, Davout arrives to hold it, the fog lifts and the Russian Guard counterattacks. [Fondation Napoléon tactical account](https://www.napoleon.org/en/history-of-the-two-empires/articles/the-battle-of-austerlitz-and-the-principles-of-war/).
- **Waterloo: Hold the Ridge — 18 June 1815 (Napoleonic, defence).** Hold Mont-Saint-Jean for five minutes. Reille attacks Hougoumont, d'Erlon the centre, Ney leads the cavalry and the Imperial Guard makes the last attack before the Prussians arrive from the east. [National Army Museum account](https://www.nam.ac.uk/explore/battle-waterloo).
- **Borodino: The Great Redoubt — 7 September 1812 (Napoleonic, attack).** Capture Bagration's flèches and the Great Redoubt. The Russian earthworks are forts on a low rise and on the Kurgan height, with the Semyonovka ravine behind the flèches; Bagration counterattacks, Cossacks raid across the Kolocha behind the French left, and Kutuzov sends his reserves from Gorki. [Battle of Borodino](https://en.wikipedia.org/wiki/Battle_of_Borodino).
- **Trafalgar: Break the Line — 21 October 1805 (Napoleonic, fleet).** Sink the Combined Fleet. Nelson's two columns attack a long French and Spanish line off Cape Trafalgar; Dumanoir's van turns back late and Gravina's squadron joins from the south. The British crews are veterans. Gibraltar is drawn much closer than it is. [Battle of Trafalgar](https://en.wikipedia.org/wiki/Battle_of_Trafalgar).
- **Jena: Out of the Fog — 14 October 1806 (Napoleonic, attack).** Capture Vierzehnheiligen and Kapellendorf. Jena on the Saale under the steep Landgrafenberg, the plateau with Closwitz, Lützeroda and Vierzehnheiligen, Isserstedt and its forest, and Kapellendorf on the road from Weimar. Lannes attacks out of the fog, Ney goes in alone, Grawert's line advances, Soult and Augereau come up on both flanks, the Saxons (the enemy's second wing) attack the Mühltal, Rüchel arrives from Weimar and Murat finishes the day. [Battle of Jena–Auerstedt](https://en.wikipedia.org/wiki/Battle_of_Jena%E2%80%93Auerstedt).
- **Aspern-Essling: The Two Villages — 21–22 May 1809 (Napoleonic, defence).** Hold Aspern and Essling for five minutes. The flat Marchfeld north of the Danube, the northern arm with its bridge, the wooded Lobau and the long bridge over the main river. Hiller attacks Aspern, Rosenberg's corps (the enemy's second wing) attacks Essling, the great bridge breaks, Archduke Charles leads the Zach regiment, Lannes is struck down and the Young Guard retakes Essling. [Battle of Aspern-Essling](https://en.wikipedia.org/wiki/Battle_of_Aspern-Essling).

## Modern missions

The eight standalone modern missions are authored the same way as the era battles, by `scripts/modern-battles.js`: small maps, whole named armies, gold for upkeep and manpower-limited recruiting, scripted waves, and a quarter of the usual manpower for the defenders in the attacks. The first four keep the IDs players bought.

- **El Alamein: Breakthrough — 23 October–4 November 1942 (attack).** Capture Tel el Eisa and Tel el Aqqaqir. Open desert between the Mediterranean and the cliffs of the Qattara Depression; Axis minefields are forts that slow the attacker and shelter the defenders; 21st Panzer comes north to close the breach and Operation Supercharge adds fresh armour. [National Army Museum account](https://www.nam.ac.uk/explore/battle-alamein).

- **Normandy: Link the Beachheads — 6–12 June 1944 (attack).** Capture Carentan and Bayeux. Landings at Utah, Omaha and Gold, with assault waves in their landing craft (marine rules), the bombardment fleet offshore, bunkers on the bluffs, the Vire estuary between Utah and Omaha, and Panzer Lehr counterattacking from Saint-Lo. [National Army Museum](https://www.nam.ac.uk/explore/d-day), [Carentan local history](https://carentanlesmarais.fr/decouvrir/dday/).
- **Kursk: Operation Citadel — 5–12 July 1943 (defence).** Hold Kursk and Oboyan for five minutes against Model from Orel and Hoth from Belgorod; the II SS Panzer Corps swings onto Prokhorovka and meets the 5th Guards Tank Army. [The Tank Museum](https://tankmuseum.org/article/background-battle-kursk).
- **Midway — 4–7 June 1942 (fleet).** Sink the Japanese warships around Midway atoll: the four carriers and their battleships, then the invasion force's escort. Ship counters stand for task groups and their aircraft; the American groups are veterans for their experienced air groups. Transports that run do not have to be sunk. [US Naval History and Heritage Command](https://www.history.navy.mil/browse-by-topic/wars-conflicts-and-operations/world-war-ii/1942/midway.html).
- **Stalingrad: The Volga Bank — September–November 1942 (defence).** Hold Mamayev Kurgan and the central landing for five minutes with the Volga at your back. The ruined city is untagged built-up ground that shelters whoever holds it; the 13th Guards cross the river, German armour drives along the Tsaritsa gorge for the landing and fresh divisions attack past the Tractor Factory, while gunboats of the Volga flotilla support from the river. [Battle of Stalingrad](https://en.wikipedia.org/wiki/Battle_of_Stalingrad).
- **Bastogne: Break the Ring — 19–26 December 1944 (attack).** Capture Assenois and keep Bastogne. You command both the surrounded 101st Airborne and the 4th Armored Division fighting up from the south through Fallschirmjäger dug in on the roads; the besiegers attack the perimeter from Champs and Noville. [Siege of Bastogne](https://en.wikipedia.org/wiki/Siege_of_Bastogne).
- **Guadalcanal: Edson's Ridge — 12–14 September 1942 (defence).** Hold Henderson Field and Lunga Point for five minutes. The Marine perimeter on the north coast between the Matanikau and Alligator Creek, with the coral ridge south of the airfield. Kawaguchi's battalions (1st and 3rd of the 124th Infantry, 2nd of the 4th) attack the ridge held by the 1st Raider and 1st Parachute Battalions; the Kuma Battalion attacks across Alligator Creek against the 3rd Battalion, 1st Marines; Oka's battalion (the enemy's second wing) attacks from the west. There are no aircraft: the fighters and the destroyers offshore appear in the briefings only. [Battle of Edson's Ridge](https://en.wikipedia.org/wiki/Battle_of_Edson%27s_Ridge), [First Offensive (USMC history)](https://www.nps.gov/parkhistory/online_books/wapa/extContent/usmc/pcn-190-003117-00/sec3.htm).
- **Monte Cassino: The Monastery — 11–18 May 1944 (attack).** Capture Monastery Hill and Pignataro. Monte Cassino and Cassino town above the Rapido, the ridges of Point 593 and Monte Cairo, the Liri valley along Route 6 and the Aurunci mountains beyond the Liri. The Polish II Corps attacks from the hills north of the monastery against the 1st Parachute Division, XIII Corps bridges the Gari at Sant'Angelo, the French Expeditionary Corps comes over the Aurunci, and the 90th Panzergrenadier Division comes down Route 6. The defenders of the Liri valley, the enemy's second wing, carry generic names. [Battle of Monte Cassino](https://en.wikipedia.org/wiki/Battle_of_Monte_Cassino), [Operation Diadem order of battle](https://en.wikipedia.org/wiki/Operation_Diadem_order_of_battle).

## Ordered campaign packs

Each stage keeps its individually drawn map (`scripts/historical-battlefields.js`) and fields its own armies (`scripts/historical-campaigns.js`): named formations for each side (Soviet, US, British, airborne and German in the 1944–45 packs, Commonwealth and Italian in the desert, US and Japanese in the Pacific; Macedonian, Persian, Indian, Carthaginian, Roman, Gallic, Numidian, crusader, Ayyubid, Scottish, English, French, Austrian, British and Portuguese and the 1813 Allies in the older ones) mixing each era's foot, heavy troops, light cavalry or motorised troops and skirmishers, engineers or rangers, a small garrison in every defended town, enemy reserves that reinforce the front objective (two infantry companies without armour in each pack's opening stage), and two reserves for the player. Each stage fields the formations that were there on its date (the 6th Airborne at the Orne bridges and the 1st Airborne at Arnhem, the 4th Indian Division at Sidi Barrani and the Australians at Bardia and Tobruk, no elephants at the Ticinus), and every reinforcement arrives under its own formation’s name. A few stages add an event of their own: Saladin’s horsemen come down on the camp on the Toron at Acre, a raiding party makes for Jaffa behind the line, Philip VI’s relief army marches on the Nieulay bridge at Calais, and the Guard reaches Ney at Lützen. Armies start at full strength, every side can pay its upkeep, and the defenders raise a quarter of their usual manpower in the attacks and half in the holds (Arnhem, Crécy, Lützen, the Trebia, Jaffa, Loudoun Hill, Rivoli, Talavera, Beda Fomm, Saipan) and the withdrawals (Oosterbeek, Dyrrhachium, Leipzig). Objectives are listed nearest the assembly area first. A town's streets, every one of which must be held to take it, are its 13-block centre; the rest of a drawn built-up district keeps its urban cover and its side's ownership but no longer counts toward the capture (whole Berlin districts of up to 689 blocks used to).

Purchase a pack once, then play it under **Missions → Store**. Only stage one starts unlocked. A victory unlocks the next stage and saves progress locally and to the connected profile. Defeats and surrenders leave the current stage available. Unlocked stages can be replayed without consuming the pack. The end-of-battle button opens the next stage’s briefing and preview. Original single-mission IDs, prices and one-shot entitlements remain intact.

These packs connect tactical perspectives across an operation; they do not claim that the same formation fought every sector. Simultaneous battles can overlap in date. Mission durations compress historical time. Generic reinforcement announcements describe game events, not purported historical dispatches.

### Berlin 1945: The Final Offensive — 250 gold

Seven sectors: Seelow Heights (16–19 April), northeastern districts (21–23 April), Köpenick–Neukölln (23–26 April), southern districts (26–28 April), Moabit/Spree (28–29 April), Reichstag (30 April–1 May), central sectors and garrison surrender (1–2 May). Districts and individual buildings are scaled town objectives; the Reichstag’s capture is distinguished from the end of the battle and the later general German surrender.

References: [German Historical Museum](https://www.dhm.de/lemo/kapitel/der-zweite-weltkrieg/kriegsverlauf/schlacht-um-berlin-1945), [Bundesarchiv situation map](https://www.bundesarchiv.de/themen-entdecken/online-entdecken/dokumente-zur-zeitgeschichte/lagekarte-zur-schlacht-um-berlin/), [Berlin historical context](https://www.berlin.de/landesdenkmalamt/denkmale/highlight-denkmale-der-alliierten/die-alliierten-in-berlin/berlin-unter-verwaltung-der-vier-maechte-1945-1948-646239.php).

### Normandy: D-Day to Cherbourg — 250 gold

Five perspectives: Operation Tonga (6 June before dawn), Omaha (6 June), Gold/Juno/Sword (6–7 June), Carentan (10–13 June), Cherbourg (22–26 June). Airborne troops begin on land. Omaha assault infantry uses marine rules to represent landing craft, not Marine Corps troops. Small western beachheads supply the landing scenarios; the old artificial offshore depot islands have been removed. Caen is not a D-Day capture. Capturing Cherbourg’s harbor objective does not make the damaged historical port immediately operational.

References: [National Army Museum](https://www.nam.ac.uk/explore/d-day), [British Army on the airborne operation](https://www.army.mod.uk/news/by-air-to-battle-on-d-day/), [ABMC on the Utah sector](https://www.abmc.gov/history/discover-the-history-of-utah-beach-american-memorial/), [Carentan](https://carentanlesmarais.fr/decouvrir/dday/), [US Army, Utah Beach to Cherbourg](https://history.army.mil/Publications/Publications-Catalog/Utah-Beach-to-Cherbourg/), [Cherbourg history](https://www.nationalww2museum.org/war/articles/assault-on-fortress-cherbourg-june-1944).

### Market Garden: Bridges and Withdrawal — 250 gold

Five missions: the ground corridor (17 September), Son’s broken bridge (18–19 September), the Arnhem north-end perimeter (19–21 September), Nijmegen/Waal (20 September), and the Oosterbeek withdrawal, Operation Berlin (25–26 September). Arnhem is a timed delaying action. The final mission requires ferrying at least three original 1st Airborne formations across the Lower Rhine and unloading them after the three-minute nightfall marker; newly trained troops do not count. Winning this evacuation is not presented as a successful Allied capture of Arnhem. The Waal assault-boat units represent US Army airborne troops using marine movement rules.

References: [National Army Museum](https://www.nam.ac.uk/explore/market-garden), [UK Ministry of Defence campaign booklet](https://assets.publishing.service.gov.uk/government/uploads/system/uploads/attachment_data/file/30056/ww2_market_garden.pdf), [Netherlands Institute of Military History](https://www.nimh.nl/militaire-geschiedenis-van-nederland/webthemas/bevrijding-van-nederland-1944-1945/grote-lijnen/operatie-market-garden).

### Operation Compass: Sidi Barrani to Beda Fomm — 250 gold

Four stages of the Western Desert Force’s offensive against the Italian Tenth Army: the fortified camps at Nibeiwa, the Tummars and Sidi Barrani (9–11 December 1940), the storming of Bardia from the west (3–5 January 1941), the southern perimeter of Tobruk and Fort Pilastrino (21–22 January 1941) and the roadblock at Beda Fomm (5–7 February 1941, a four-minute hold at Sidi Saleh with the Pimple to the north). Named British, Indian and Australian formations (the 7th Royal Tank Regiment’s Matildas, the 4th Armoured Brigade, Combe Force) face named Italian divisions; no generals lead either side. The desert stages are drawn on sand. The Beda Fomm hold folds two days of Italian attacks on Combe Force and the 4th Armoured Brigade into one battle.

References: [Operation Compass](https://en.wikipedia.org/wiki/Operation_Compass), [Battle of Bardia](https://en.wikipedia.org/wiki/Battle_of_Bardia), [British capture of Tobruk](https://en.wikipedia.org/wiki/British_capture_of_Tobruk), [Battle of Beda Fomm](https://en.wikipedia.org/wiki/Battle_of_Beda_Fomm).

### The Central Pacific: Tarawa to Okinawa — 250 gold

Four separate island battles, months apart: Betio at Tarawa (20–23 November 1943, a landing over the reef at Red Beach One), the Japanese attack down the Tanapag plain on Saipan (7 July 1944, a four-minute hold), the landings on Iwo Jima (19 February–26 March 1945: Mount Suribachi and the first two airfields) and the Shuri line on Okinawa (April–May 1945: Kakazu Ridge, Sugar Loaf Hill and Shuri Castle). The landing stages use the era’s marine units, with named warships offshore (the battleships Maryland, Colorado and Tennessee and the destroyer Ringgold at Tarawa; Tennessee, Idaho, Nevada and Texas at Iwo Jima). There are no aircraft. The pack connects battles of the same drive across the Central Pacific; it does not claim the same units fought in each.

References: [Battle of Tarawa](https://en.wikipedia.org/wiki/Battle_of_Tarawa), [Battle of Saipan](https://en.wikipedia.org/wiki/Battle_of_Saipan), [Battle of Iwo Jima](https://en.wikipedia.org/wiki/Battle_of_Iwo_Jima), [Battle of Okinawa](https://en.wikipedia.org/wiki/Battle_of_Okinawa).

### Alexander: From the Granicus to the Hydaspes — 250 gold

Four of Alexander the Great's battles, years apart: the Granicus (May 334 BCE), Issus (November 333 BCE), the Persian Gates (January 330 BCE) and the Hydaspes (May 326 BCE). Alexander leads the player's army in every stage; Spithridates, Darius III, Ariobarzanes and Porus lead the enemy in turn. At the Persian Gates the wall can be stormed head-on, but a rough track over the eastern heights leads around it, as the local guide's path did. Porus's war elephants are named heavy units using the ancient era's heavy troops.

References: [Battle of the Granicus](https://en.wikipedia.org/wiki/Battle_of_the_Granicus), [Battle of Issus](https://en.wikipedia.org/wiki/Battle_of_Issus), [Battle of the Persian Gate](https://en.wikipedia.org/wiki/Battle_of_the_Persian_Gate), [Battle of the Hydaspes](https://en.wikipedia.org/wiki/Battle_of_the_Hydaspes).

### Hannibal: From the Alps to Lake Trasimene — 250 gold

Hannibal’s march into Italy: the Allobroges’ ambush below the Alpine pass (October 218 BCE: seize the heights above the road, then their town), the cavalry battle on the Ticinus against Publius Scipio (November 218 BCE), the Trebia (December 218 BCE, a four-minute hold: Sempronius Longus’s legions, having waded the river, attack the Carthaginian line, while Mago’s horse and foot wait in the overgrown stream bed on their flank) and Lake Trasimene (21 June 217 BCE: Gaius Flaminius’s column caught between the hills and the lake). Hannibal leads the player’s army in every stage; his war elephants are named heavy units.

References: [Hannibal’s crossing of the Alps](https://en.wikipedia.org/wiki/Hannibal%27s_crossing_of_the_Alps), [Battle of Ticinus](https://en.wikipedia.org/wiki/Battle_of_Ticinus), [Battle of the Trebia](https://en.wikipedia.org/wiki/Battle_of_the_Trebia), [Battle of Lake Trasimene](https://en.wikipedia.org/wiki/Battle_of_Lake_Trasimene).

### Caesar: The Civil War — 250 gold

Caesar’s war against Pompey and his allies: Ilerda in Spain (June–August 49 BCE: the hill before the town, the Pompeian camp and the Ebro road beyond the Sicoris), Dyrrhachium (July 48 BCE), Pharsalus (9 August 48 BCE: a fourth line of cohorts waits behind Caesar’s right for Labienus’s cavalry) and Thapsus (6 April 46 BCE: the camps of Metellus Scipio, King Juba and Afranius beside the salt lagoon). Dyrrhachium is a withdrawal: hold the camp until the nightfall marker at 3:00, then bring at least three original legions (Legio …) over the ford of the Genusus to the Apollonia road; newly raised troops and the cavalry rearguard do not count. Caesar leads the player’s army in every stage; Afranius, Pompey and Metellus Scipio lead the enemy.

References: [Battle of Ilerda](https://en.wikipedia.org/wiki/Battle_of_Ilerda), [Battle of Dyrrhachium (48 BC)](https://en.wikipedia.org/wiki/Battle_of_Dyrrhachium_(48_BC)), [Battle of Pharsalus](https://en.wikipedia.org/wiki/Battle_of_Pharsalus), [Battle of Thapsus](https://en.wikipedia.org/wiki/Battle_of_Thapsus).

### Richard I: The Third Crusade — 250 gold

Richard the Lionheart in the Holy Land: the fall of Acre (June–July 1191: the Accursed Tower, the Tower of Flies and the city, defended by Qaraqush), Arsuf (7 September 1191: the crusader column on the coast road attacked out of the Forest of Arsuf), the night raid on Saladin’s great caravan at the Round Cistern (June 1192) and Jaffa (5 August 1192, a four-minute hold of the camp outside the walls with the town at your back). Accounts of the caravan raid vary between 22 and 24 June, so the stage gives only the month. The Ayyubid army is led by Saladin at Arsuf and Jaffa.

References: [Siege of Acre (1189–1191)](https://en.wikipedia.org/wiki/Siege_of_Acre_(1189%E2%80%931191)), [Battle of Arsuf](https://en.wikipedia.org/wiki/Battle_of_Arsuf), [Third Crusade](https://en.wikipedia.org/wiki/Third_Crusade), [Battle of Jaffa (1192)](https://en.wikipedia.org/wiki/Battle_of_Jaffa_(1192)).

### Robert the Bruce: The Road to Bannockburn — 250 gold

Robert the Bruce’s war for the Scottish crown: Loudoun Hill (10 May 1307, a four-minute hold behind the ditches Bruce dug across the road against Aymer de Valence), the night storming of Perth (January 1313: wade the town ditch at the west wall, then take the town and the Tay quay), Thomas Randolph’s climb up the castle rock at Edinburgh (14 March 1314, against the garrison of Piers de Lubaud) and Bannockburn (23–24 June 1314: from New Park over the Bannock Burn and the Pelstream onto the carse). Barbour and the Lanercost chronicle differ on the date of Perth (8 or 10 January); whether a bridge over the Tay stood in 1313 is uncertain, so the objective is the quay.

References: [Battle of Loudoun Hill](https://en.wikipedia.org/wiki/Battle_of_Loudoun_Hill), [Robert the Bruce](https://en.wikipedia.org/wiki/Robert_the_Bruce), [Edinburgh Castle](https://en.wikipedia.org/wiki/Edinburgh_Castle), [Battle of Bannockburn](https://en.wikipedia.org/wiki/Battle_of_Bannockburn).

### Edward III: The Crécy Campaign — 250 gold

Four stages of Edward III's campaign in France: the storming of Caen (26 July 1346), the crossing of the Somme at Blanchetaque (24 August 1346), the stand at Crécy (26 August 1346, a four-minute hold on the windmill ridge) and the siege of Calais (September 1346–August 1347). English longbowmen are the medieval era's archers; Genoese crossbowmen march with the French. The Calais stage compresses an eleven-month siege and Philip VI's failed relief at the Nieulay bridge into one battle; the castle of Caen, which held out, is not an objective.

References: [Crécy campaign](https://en.wikipedia.org/wiki/Cr%C3%A9cy_campaign), [Battle of Caen (1346)](https://en.wikipedia.org/wiki/Battle_of_Caen_(1346)), [Battle of Blanchetaque](https://en.wikipedia.org/wiki/Battle_of_Blanchetaque), [Battle of Crécy](https://en.wikipedia.org/wiki/Battle_of_Cr%C3%A9cy), [Siege of Calais](https://en.wikipedia.org/wiki/Siege_of_Calais_(1346%E2%80%931347)).

### Bonaparte in Italy: From Lodi to Rivoli — 250 gold

The young General Bonaparte’s first campaign: the bridge at Lodi (10 May 1796, against Sebottendorf’s rearguard; French cavalry fords the Adda upstream), Castiglione (5 August 1796: Monte Medolano and Solferino, with Fiorella’s division coming up the Guidizzolo road into the Austrian rear), the dikes and marshes of Arcole (15–17 November 1796) and the Rivoli plateau (14 January 1797, a four-minute hold against Alvinczi’s converging columns). The Austrian army has no Tyrolean jägers or cuirassiers, which were not in the Italian theatre in this form in 1796.

References: [Battle of Lodi](https://en.wikipedia.org/wiki/Battle_of_Lodi), [Battle of Castiglione](https://en.wikipedia.org/wiki/Battle_of_Castiglione), [Battle of Arcole](https://en.wikipedia.org/wiki/Battle_of_Arcole), [Battle of Rivoli](https://en.wikipedia.org/wiki/Battle_of_Rivoli).

### Wellington in the Peninsula — 250 gold

Wellington’s war in Spain: Talavera (27–28 July 1809, a four-minute hold of the Cerro de Medellín against Marshal Victor), the storming of Ciudad Rodrigo (8–19 January 1812: the Renaud redoubt on the Greater Teson, then the great and lesser breaches, against General Barrié), Salamanca (22 July 1812: the Greater Arapile and Thomières’s division, with Pakenham’s 3rd Division and D’Urban’s Portuguese cavalry as detachments) and Vitoria (21 June 1813: over the Zadorra to the Arínez heights, the Bayonne road and the town, with Graham’s column coming in from the north). The Talavera army uses 1809 names only: no Light Division, which was formed in 1810, and no Portuguese troops, who were not on the field. Wellesley was made Viscount Wellington after Talavera; the later stages use the title.

References: [Battle of Talavera](https://en.wikipedia.org/wiki/Battle_of_Talavera), [Siege of Ciudad Rodrigo (1812)](https://en.wikipedia.org/wiki/Siege_of_Ciudad_Rodrigo_(1812)), [Battle of Salamanca](https://en.wikipedia.org/wiki/Battle_of_Salamanca), [Battle of Vitoria](https://en.wikipedia.org/wiki/Battle_of_Vitoria).

### 1813: From Lützen to Leipzig — 250 gold

Napoleon's German campaign of 1813: Lützen (2 May, Ney's conscripts hold the villages until the Guard arrives), Bautzen (20–21 May), Dresden (26–27 August) and the retreat from Leipzig (18–19 October). Leipzig is a withdrawal: hold the city until the nightfall marker at 3:00, then bring at least three original Imperial Guard formations over the causeway to Lindenau; newly raised troops and the rearguard do not count. The briefing describes the Elster bridge being blown too early; in the game the bridge stays open.

References: [German campaign of 1813](https://en.wikipedia.org/wiki/German_campaign_of_1813), [Battle of Lützen (1813)](https://en.wikipedia.org/wiki/Battle_of_L%C3%BCtzen_(1813)), [Battle of Bautzen (1813)](https://en.wikipedia.org/wiki/Battle_of_Bautzen_(1813)), [Battle of Dresden](https://en.wikipedia.org/wiki/Battle_of_Dresden), [Battle of Leipzig](https://en.wikipedia.org/wiki/Battle_of_Leipzig).

Every scenario starts with empty town buildings, separated town footprints and non-overlapping authored units. Ordinary starting ground units are on land connected to one of their own towns. The normal 50% opening-force reduction applies. Terrain and previews are generated entirely in code.

## Individually authored geography

Each of the sixty-one campaign stages now has its own plan in `scripts/historical-battlefields.js`. Water courses and town coordinates are unique for every stage; changing a random seed is not used as a substitute for designing a different battlefield. Maps remain compressed, north-up tactical interpretations rather than survey maps or exact historical frontlines.

- **Seelow:** Oder meanders, the Alte Oder, low floodplain, western escarpment and southwest hinterland.
- **Northeastern Berlin:** separate street districts, Weißensee lake, the Panke and park ground.
- **Southeastern Berlin:** Spree/Dahme junction, Müggelsee and wooded banks, with approaches toward Treptow and Neukölln.
- **Southern Berlin:** the Tempelhof airfield apron, Schöneberg blocks and Landwehrkanal crossings.
- **Moabit:** the Spree bend, Humboldthafen channel and government-quarter approach, with Tiergarten to the south.
- **Reichstag:** a closer Spree crossing, open Königsplatz, government buildings and wooded Tiergarten.
- **Central Berlin:** dense central blocks between the Spree and Landwehrkanal, with separate Mitte, Potsdamer Platz and Chancellery sectors.
- **Tonga:** a straighter man-made canal beside a winding Orne, Dives on the eastern flank, airborne ground east of the bridge objectives.
- **Omaha:** concave shoreline, bluff belt, three exit valleys and inland hedgerow ground.
- **Eastern beaches:** three distinct coastal sectors, Seulles drainage and the Orne estuary.
- **Carentan:** the Douve/Merderet system, flooded meadows, northern causeway and eastern estuary.
- **Cherbourg:** headlands around a recessed roadstead, the Divette valley and inland Roule heights.
- **Ground corridor:** canal bridgehead, diagonal advance road, wooded heath and the Dommel flank.
- **Son:** long canal reaches, the broken road crossing and a curving Dommel tributary; the western detour crossing is a gameplay allowance.
- **Arnhem:** north-end urban perimeter backed by a broad Lower Rhine bend, with polder south of the river.
- **Nijmegen:** a wide Waal bend, western assault-boat positions, two bridge approaches and southeastern high ground.
- **Oosterbeek:** wooded northern perimeter and a bridge-free river evacuation to the southern Driel area.
- **Granicus:** the river running north to the Propontis, a steep eastern bank above two fords, and the Persian camp and Zeleia road behind it.
- **Issus:** a coastal strip between the Gulf of Issus and the Amanus foothills, cut by the Pinarus, with Darius's camp beyond.
- **Persian Gates:** a walled defile between mountain ridges, with a shepherd's track over the eastern heights to the Persian camp.
- **Hydaspes:** the monsoon-swollen river, a wooded headland upstream that hides a second crossing, and flooded ground on the east bank.
- **Caen:** the old town and castle north of the Odon, the island quarter of Saint-Jean between the Odon and the Orne, and Vaucelles beyond.
- **Blanchetaque:** the wide tidal Somme near its bay, the chalk ford and its flats, the held Abbeville bridge and the Forest of Crécy.
- **Crécy:** the slope between Crécy and Wadicourt with the windmill on the crest, the Vallée des Clercs below and the forest behind.
- **Calais:** the port ringed by marsh and water, the siege town of Villeneuve-la-Hardie, the Nieulay bridge and the Sangatte heights.
- **Lützen:** four villages south of Lützen, Kaja among them, and the Flossgraben the Allies crossed.
- **Bautzen:** the Spree, the town on its rise and the fortified heights from Kreckwitz and Preititz to the southern hills.
- **Dresden:** the Elbe, the city on its south bank, the Weißeritz gorge cutting off the Allied left and the Räcknitz heights.
- **Leipzig:** the city between the Pleisse and the Elster, the Elster meadows and the single causeway west to Lindenau.
- **Alpine pass:** a mountain torrent beside the road to the pass, with the heights above the road and the Allobroges’ town among the peaks.
- **Ticinus:** the plain west of the Ticinus, Scipio’s bridge and the Po to the south.
- **Trebia:** the Trebia between the two armies, the Carthaginian line on the west bank and Mago’s overgrown stream bed on the flank.
- **Lake Trasimene:** the lake shore, the hills above it and the Borghetto defile at the western end.
- **Ilerda:** the Sicoris below the town, the hill before Ilerda, Caesar’s crossing upstream and the Ebro road.
- **Dyrrhachium:** the Adriatic coast, Caesar’s lines around the height of Petra and the ford of the Genusus on the road to Apollonia.
- **Pharsalus:** the plain of Pharsalus beside the Enipeus, with Pompey’s camp on its hill.
- **Thapsus:** the town on the Mediterranean, the salt lagoon behind it and the three camps around the lagoon.
- **Acre:** the walled city on the Bay of Acre, the Belus, the crusader camp on the Toron and Saladin’s hills.
- **Arsuf:** the coast road between the Mediterranean and the Forest of Arsuf.
- **The great caravan:** the road from Egypt across the sand, the Judean foothills and the Round Cistern.
- **Jaffa:** the town and harbour, the camp outside the walls, orchards and the Ramla road.
- **Loudoun Hill:** the road below the hill narrowed by bogs and the two ditches Bruce dug, with the River Irvine to the south.
- **Perth:** the Tay and its quay, the town ditch with the wading place by the west wall, the North and South Inches and Kinnoull Hill.
- **Edinburgh Castle:** the castle rock and ridge, Randolph’s climb up the north face, the town, Calton Hill and the Water of Leith.
- **Bannockburn:** New Park, the Bannock Burn and the Pelstream across the carse, the Forth, Gillies’ Hill and the road to Stirling Castle.
- **Lodi:** the Adda and the long bridge, the town on the west bank and the cavalry ford upstream.
- **Castiglione:** the Chiese, the Solferino hills, Monte Medolano and the plain of Medole.
- **Arcole:** the Adige and the Alpone, the Arcole marshes and the dike road to the bridge.
- **Rivoli:** the Rivoli plateau between Monte Baldo, the Trambasore heights and the Adige in the Osteria gorge.
- **Talavera:** the Cerro de Medellín and the Cerro de Cascajal across the Portiña, the Sierra de Segurilla, Talavera’s olive groves and the Tagus.
- **Ciudad Rodrigo:** the walled town above the Agueda, the Greater Teson and the redoubt.
- **Salamanca:** the Lesser and Greater Arapiles, the southern ridge and the Tormes.
- **Vitoria:** the Zadorra and its bridges, the Arínez and Puebla heights, the Gamarra bridge and the town.
- **Sidi Barrani:** the coast, the escarpment and the Enba gap between the camps.
- **Bardia:** the fortress by the sea behind its perimeter wire and anti-tank ditch, cut by a wadi.
- **Tobruk:** the harbour, the Pilastrino ridge and the El Adem road.
- **Beda Fomm:** the Via Balbia between the Gulf of Sirte and the desert, the salt marsh and the Pimple.
- **Tarawa:** Betio, the reef and the lagoon, the long pier and the palm groves around the airfield.
- **Saipan:** the Tanapag plain between the Philippine Sea and the hills, with Paradise Valley behind.
- **Iwo Jima:** Mount Suribachi on the narrow south-western neck, the black-sand beaches on the south-east coast and the Motoyama plateau.
- **Okinawa:** the Shuri heights, Kakazu Ridge and Sugar Loaf Hill, the Asa River and Naha by the East China Sea.

The modern standalone scenarios keep their individual settings. Kursk gains a Seim valley and bridges; Midway has separate elongated islands and no road across the lagoon. Named geographic features and authored road bends survive scenario import/export.

Additional terrain references: [UK Ministry of Defence operation map](https://assets.publishing.service.gov.uk/government/uploads/system/uploads/attachment_data/file/30056/ww2_market_garden.pdf), [US Army terrain account for the Douve and Merderet](https://history.army.mil/Portals/143/Images/Publications/Publication%20By%20Title%20Images/U%20Pdf/CMH_Pub_100-12.pdf), [National Museum of the Royal Navy D-Day map](https://dday.nmrn.org.uk/), [Bundesarchiv Berlin map](https://www.bundesarchiv.de/themen-entdecken/online-entdecken/dokumente-zur-zeitgeschichte/lagekarte-zur-schlacht-um-berlin/).
