'use strict';
// Individually laid-out, north-up tactical maps. Coordinates are deliberately
// compressed for RTS play, but rivers, relief and approaches have distinct plans.
const SP=27;
const {terrainNoise}=require('./store-mission-design');
const river=(name,points,width=1.25)=>({name,points,width});
const patch=(type,ellipse,name)=>({type,ellipse,name});
const road=(from,to,via=[])=>({from,to,via});
const PLANS={
 'berlin-01-seelow':{
  size:44,towns:[[19,19,1],[-3,-5,2],[-27,14,2]],front:['x',12,1],
  rivers:[river('Oder',[[29,-36],[25,-23],[29,-8],[24,5],[26,18],[21,36]],1.9),river('Alte Oder',[[13,-36],[11,-22],[16,-10],[12,3],[16,10]],.7)],
  patches:[patch('swamp',[20,-13,5,14],'Oderbruch'),patch('swamp',[20,10,4,8]),patch('hill',[-5,-18,5,19],'Seelow Heights'),patch('hill',[-10,13,7,16]),patch('forest',[-30,-22,14,10]),patch('forest',[-31,26,15,7])],
  bridges:[[26,-19],[25,15]],roads:[road(0,1,[[10,10],[6,-4]]),road(1,2,[[-14,3]])],forts:[[0,-13],[-7,2],[-13,19]],
  labels:[['Oderbruch',18,-3,'land'],['Seelow Heights',-10,-18,'land']],note:'The Oderbruch floodplain lies east of the heights; the Soviet bridgehead attacks west toward Seelow and Müncheberg.'
 },
 'berlin-02-northeast':{
  size:40,towns:[[31,17,1],[3,-8,2],[13,18,2],[-19,-22,2]],front:['x',26,1],
  rivers:[river('Panke',[[-25,-33],[-26,-22],[-21,-12],[-23,0],[-17,12],[-22,32]],.65)],lakes:[[-1,-19,3.8,2.4,'Weißensee']],
  patches:[patch('urban',[-15,-20,12,8]),patch('urban',[5,-7,18,12]),patch('urban',[14,17,15,10]),patch('forest',[-4,8,7,5],'Friedrichshain'),patch('forest',[-32,-24,8,8]),patch('forest',[31,-22,9,7])],
  roads:[road(0,2,[[25,19]]),road(2,1,[[11,7],[6,0]]),road(1,3,[[-9,-12]])],bridges:[[-21,-12]],forts:[[19,6],[-9,-13]],
  labels:[['Weißensee lake',-1,-24,'water'],['Friedrichshain',-3,8,'land']],note:'Three different northeastern approaches surround Weißensee, with the Panke on the western edge and distinct built-up districts.'
 },
 'berlin-03-southeast':{
  size:42,towns:[[30,27,1],[16,3,2],[-3,10,2],[-27,18,2]],front:['y',22,1],
  rivers:[river('Spree',[[44,16],[30,15],[19,10],[8,1],[-4,-3],[-19,-8],[-44,-15]],1.7),river('Dahme',[[20,36],[16,25],[20,17],[19,10]],1.25),river('Landwehrkanal',[[-44,5],[-30,2],[-16,3],[-4,-3]],.65)],
  lakes:[[31,15,9,5,'Müggelsee']],patches:[patch('forest',[28,-11,11,12]),patch('forest',[35,29,9,7]),patch('forest',[2,9,5,8],'Treptower Park'),patch('urban',[-26,18,12,10]),patch('urban',[-3,10,8,8]),patch('urban',[15,2,8,6])],
  bridges:[[18,10],[11,3],[17,25],[-2,-3],[-21,2]],roads:[road(0,1,[[22,26],[17,25],[12,17],[18,10]]),road(1,2,[[7,4]]),road(2,3,[[-15,14]])],forts:[[8,13],[-18,11]],
  labels:[['Müggelsee',31,13,'water'],['Treptower Park',1,17,'land']],note:'The Spree and Dahme meet by Köpenick; Müggelsee, wooded banks and the southwest approach toward Neukölln shape this sector.'
 },
 'berlin-04-south':{
  size:40,towns:[[-5,27,1],[17,6,2],[-24,1,2],[2,-14,2]],front:['y',22,1],
  rivers:[river('Landwehrkanal',[[-42,-6],[-27,-9],[-16,-7],[-4,-7],[7,-4],[22,-8],[42,-6]],.8)],
  patches:[patch('urban',[-24,0,12,17]),patch('urban',[15,2,15,12]),patch('urban',[0,-17,17,10]),patch('forest',[-30,-23,10,7]),patch('grass',[15,19,16,8],'Tempelhof airfield'),patch('grass',[-7,10,4,9])],
  bridges:[[-18,-7],[5,-5],[25,-8]],roads:[road(0,1,[[1,22],[13,13]]),road(0,2,[[-15,17],[-23,10]]),road(1,3,[[7,0],[5,-5]]),road(2,3,[[-18,-7],[-8,-12]])],forts:[[8,0],[-17,-1]],
  labels:[['Tempelhof airfield',16,20,'land'],['Landwehrkanal',-29,-12,'water']],note:'A broad airfield apron south of Tempelhof contrasts with Schöneberg street blocks and the canal separating the northern approaches.'
 },
 'berlin-05-spree':{
  size:36,towns:[[-23,-20,1],[0,-4,2],[20,17,2]],front:['y',-15,-1],
  rivers:[river('Spree',[[-38,10],[-28,9],[-19,2],[-15,-7],[-6,-11],[3,-8],[6,1],[15,7],[28,5],[38,10]],1.6),river('Humboldthafen',[[-2,-10],[-2,-18],[-1,-28]],.9)],
  patches:[patch('urban',[-24,-15,13,8]),patch('urban',[5,-1,12,10]),patch('urban',[23,15,11,10]),patch('forest',[-12,19,16,9],'Tiergarten'),patch('grass',[0,14,5,7])],
  bridges:[[1,-9],[-17,-3],[22,6]],roads:[road(0,1,[[-15,-17],[-4,-15],[1,-9]]),road(1,2,[[7,3],[13,10]])],forts:[[11,12],[0,3]],
  labels:[['Humboldthafen',-7,-24,'water'],['Tiergarten',-13,20,'land']],note:'Moabit lies across a tight Spree bend from the government-quarter approach, with the harbor channel and Tiergarten limiting flanks.'
 },
 'berlin-06-reichstag':{
  size:35,towns:[[-15,-24,1],[-8,-5,2],[10,-7,2],[-21,16,2]],front:['y',-21,-1],
  rivers:[river('Spree',[[-37,-4],[-27,-7],[-17,-15],[-5,-18],[8,-13],[22,-12],[37,-17]],1.25)],
  patches:[patch('urban',[17,3,16,21]),patch('urban',[-14,-24,14,7]),patch('forest',[-19,15,16,12],'Tiergarten'),patch('urban',[-11,-5,7,5]),patch('grass',[-6,-3,7,5],'Königsplatz'),patch('grass',[-21,16,7,2])],
  bridges:[[-15,-16],[10,-13]],roads:[road(0,1,[[-17,-20],[-15,-16],[-13,-10]]),road(1,2,[[0,-5]]),road(1,3,[[-16,4],[-21,9]])],forts:[[15,-1],[-12,7]],
  labels:[['Tiergarten',-22,23,'land'],['Königsplatz',-7,1,'land']],note:'A close assault sector around the Spree bridgehead, open Königsplatz, the Reichstag and the wooded Tiergarten rather than a rural district template.'
 },
 'berlin-07-center':{
  size:37,towns:[[-28,-22,1],[15,-13,2],[-16,17,2],[4,7,2]],front:['x',-24,-1],
  rivers:[river('Spree',[[-39,2],[-29,-5],[-23,-17],[-12,-22],[1,-23],[15,-21],[28,-18],[39,-20]],1.3),river('Landwehrkanal',[[-39,25],[-27,23],[-12,27],[2,25],[17,26],[39,14]],.65)],
  patches:[patch('urban',[9,-5,25,21]),patch('urban',[-14,14,15,9]),patch('urban',[-28,-22,8,6]),patch('forest',[-28,7,10,12],'Western Tiergarten'),patch('grass',[1,9,3,5])],
  bridges:[[-26,-10],[15,-21],[-15,26],[27,21]],roads:[road(0,1,[[-22,-25],[-3,-26],[15,-21]]),road(1,3,[[11,-2]]),road(3,2,[[-5,10]])],forts:[[11,4],[-8,12]],
  labels:[['Central Berlin',20,3,'land']],note:'The final center is a continuous urban sector between the Spree and Landwehrkanal, with the Tiergarten to the west and separate central objectives.'
 },
 'normandy-01-tonga':{
  size:40,towns:[[22,13,1],[-15,-5,2],[15,-5,2],[27,-23,2]],front:['y',9,1],
  sea:{axis:'y',side:-1,points:[[-42,-30],[-20,-31],[0,-28],[20,-30],[42,-27]]},
  rivers:[river('Caen Canal',[[-11,-34],[-11,-15],[-9,2],[-10,18],[-12,34]],.8),river('Orne',[[4,-34],[7,-23],[5,-13],[9,-3],[5,8],[10,20],[11,34]],1.25),river('Dives',[[35,-34],[32,-20],[36,-5],[31,11],[35,34]],.65)],
  patches:[patch('forest',[24,21,9,6]),patch('forest',[-27,15,9,12]),patch('swamp',[26,-20,4,7]),patch('hill',[26,-5,5,10]),patch('urban',[-15,-5,3,3]),patch('urban',[15,-5,3,3])],
  bridges:[[-10,-6],[7,-6]],roads:[road(0,2,[[23,4],[20,-1]]),road(2,1,[[7,-6],[-1,-6],[-10,-6]]),road(2,3,[[22,-13]])],forts:[[26,-20]],
  labels:[['Caen Canal',-18,23,'water'],['Orne',6,26,'water'],['Dives',31,23,'water']],note:'The relatively straight man-made Caen Canal contrasts with the meandering Orne; the airborne landing zone is east of both bridge objectives.'
 },
 'normandy-02-omaha':{
  size:42,towns:[[-33,-1,1],[-22,9,2],[0,12,2],[24,11,2]],front:['beachhead',0,0],
  sea:{axis:'y',side:-1,points:[[-44,-1],[-31,-6],[-19,-10],[-5,-12],[8,-11],[23,-7],[44,0]]},
  patches:[patch('hill',[-26,2,10,3],'Western bluffs'),patch('hill',[0,1,12,4],'Omaha bluffs'),patch('hill',[27,4,11,4]),patch('forest',[-22,24,13,6]),patch('forest',[11,26,19,5]),patch('grass',[-22,5,2,6]),patch('grass',[0,6,2,7]),patch('grass',[24,7,2,7])],
  roads:[road(0,1,[[-30,3],[-25,5]]),road(1,2,[[-13,13]]),road(2,3,[[12,14]])],forts:[[-24,0],[-4,0],[26,5]],
  landing:[[-28,-13],[-14,-17],[4,-18],[24,-13]],fleet:[[-28,-23],[-10,-27],[8,-25],[29,-20]],
  labels:[['Omaha Beach',0,-6,'land'],['Bocage',9,26,'land']],note:'A concave beach, bluff line and three inland exit valleys lead into hedgerow country. The small western foothold replaces the old artificial offshore depot island.'
 },
 'normandy-03-east':{
  size:44,towns:[[-34,1,1],[-19,-2,2],[4,0,2],[28,10,2]],front:['beachhead',0,0],
  sea:{axis:'y',side:-1,points:[[-46,-5],[-33,-11],[-17,-12],[-3,-9],[10,-11],[24,-6],[36,-3],[46,4]]},
  rivers:[river('Seulles',[[1,35],[-2,22],[3,13],[5,3],[4,-10]],.7),river('Orne',[[39,35],[33,24],[36,13],[33,3],[37,-3]],1.05)],
  patches:[patch('hill',[-24,12,10,4]),patch('forest',[-16,24,13,7]),patch('forest',[22,25,12,6]),patch('urban',[5,0,5,3]),patch('urban',[28,10,5,5]),patch('grass',[18,6,8,5])],
  bridges:[[4,2],[34,20]],roads:[road(0,1,[[-28,0]]),road(1,2,[[-9,2],[4,2]]),road(2,3,[[18,7]])],forts:[[-25,-5],[15,1],[30,5]],
  landing:[[-26,-18],[-10,-16],[10,-18],[30,-9]],fleet:[[-31,-26],[-12,-26],[9,-26],[33,-20]],
  labels:[['Gold',-23,-7,'land'],['Juno',4,-5,'land'],['Sword',29,0,'land']],note:'Three different coastal sectors are separated by the Seulles and the Orne estuary, with open landing grounds giving way to villages inland.'
 },
 'normandy-04-carentan':{
  size:41,towns:[[-14,-23,1],[-5,8,2],[20,-3,2],[2,25,2]],front:['y',-17,-1],
  sea:{axis:'x',side:1,points:[[-34,40],[-20,35],[-8,32],[5,37],[34,44]]},
  rivers:[river('Douve',[[-43,-3],[-31,0],[-17,-7],[-4,-8],[8,-13],[22,-11],[31,-18],[43,-18]],1.15),river('Merderet',[[-22,-35],[-26,-24],[-21,-14],[-17,-7]],.7)],
  patches:[patch('swamp',[-18,-5,16,6],'Flooded meadows'),patch('swamp',[6,-8,14,7]),patch('forest',[-27,19,10,11]),patch('forest',[24,20,11,9]),patch('urban',[-5,8,5,4]),patch('grass',[-8,-4,2,17]),patch('grass',[16,0,7,2])],
  bridges:[[-7,-8],[-24,-21]],roads:[road(0,1,[[-10,-15],[-7,-8],[-7,0]]),road(1,2,[[8,4],[16,0]]),road(1,3,[[-2,18]])],forts:[[-10,2],[9,12]],
  labels:[['Flooded Douve valley',-22,-4,'land'],['Carentan causeway',-12,-13,'land']],note:'The Douve and Merderet join in low flooded meadows, with a narrow northern causeway and the estuary opening east of Carentan.'
 },
 'normandy-05-cherbourg':{
  size:40,towns:[[-7,25,1],[-4,8,2],[-6,-9,2],[20,-15,2]],front:['y',20,1],
  sea:{axis:'y',side:-1,points:[[-42,-19],[-31,-25],[-22,-22],[-14,-14],[-5,-12],[5,-13],[15,-18],[27,-25],[42,-22]]},
  rivers:[river('Divette',[[-17,34],[-13,21],[-16,11],[-10,1],[-8,-11]],.65)],
  patches:[patch('hill',[-2,12,6,10],'Fort du Roule'),patch('hill',[-28,7,9,16]),patch('forest',[-29,21,11,9]),patch('urban',[-6,-7,11,6]),patch('urban',[19,-14,8,4]),patch('grass',[7,-5,4,7])],
  bridges:[[-10,1],[-14,17]],roads:[road(0,1,[[-4,17]]),road(1,2,[[-10,1]]),road(2,3,[[6,-12],[14,-14]])],forts:[[-2,13],[-23,-2],[20,-10]],
  labels:[['Cherbourg roadstead',2,-23,'water'],['Roule heights',3,13,'land']],note:'A recessed harbor and headlands frame the northern port. Fort du Roule rises inland to the south, approached through a different river valley.'
 },
 'market-01-corridor':{
  size:40,towns:[[-22,26,1],[-5,-1,2],[18,-24,2]],front:['y',22,1],
  rivers:[river('Bocholt–Herentals Canal',[[-42,17],[-24,18],[-8,15],[8,17],[24,15],[42,13]],.9),river('Dommel',[[29,34],[23,21],[28,9],[19,-3],[23,-15],[18,-34]],.75)],
  patches:[patch('forest',[-18,1,9,13]),patch('forest',[4,-12,8,10]),patch('forest',[33,-23,8,9]),patch('swamp',[-28,12,7,4]),patch('hill',[6,12,7,5]),patch('urban',[18,-23,8,6])],
  bridges:[[-21,18],[22,-14]],roads:[road(0,1,[[-21,18],[-15,10],[-9,6]]),road(1,2,[[3,-9],[10,-16]])],forts:[[-10,6],[8,-15]],
  labels:[['Ground corridor',-8,14,'land'],['Wooded heath',-23,-4,'land']],note:'A diagonal road corridor links the canal bridgehead, wooded heath around Valkenswaard and the Eindhoven approach; the Dommel constrains the east flank.'
 },
 'market-02-son':{
  size:38,towns:[[-10,24,1],[-10,3,1],[-5,-17,2]],front:['y',0,1],
  rivers:[river('Wilhelmina Canal',[[-40,-3],[-24,-3],[-8,-4],[7,-7],[23,-8],[40,-12]],.95),river('Dommel',[[21,33],[15,22],[18,13],[12,3],[5,-7]],.65)],
  patches:[patch('forest',[-26,-18,10,10]),patch('forest',[29,-19,9,9]),patch('urban',[-10,23,12,7]),patch('urban',[-9,3,5,4]),patch('urban',[-5,-17,5,4]),patch('swamp',[19,10,4,6])],
  bridges:[[-31,-3]],broken:[-7,-4],roads:[road(0,1,[[-11,13]]),road(1,2,[[-7,-4],[-5,-10]])],forts:[[-1,-10],[4,-23]],
  labels:[['Broken crossing',-7,-5,'land'],['Wilhelmina Canal',21,-12,'water']],note:'The man-made canal has long straight reaches and a missing road bridge at Son; the curving Dommel joins from the southeast. A far-west crossing is a scaled gameplay detour.'
 },
 'market-03-arnhem':{
  size:37,towns:[[8,5,1],[29,-5,2],[-21,-9,2]],front:['perimeter',0,0],
  rivers:[river('Lower Rhine',[[-39,14],[-27,12],[-14,7],[-2,9],[12,15],[26,13],[39,6]],1.55)],
  patches:[patch('urban',[8,-8,26,14]),patch('urban',[-22,-9,8,8]),patch('forest',[-26,-24,13,6]),patch('forest',[-5,-21,7,5],'Sonsbeek'),patch('swamp',[-20,23,12,5]),patch('grass',[24,24,13,6])],
  bridges:[[10,14]],roads:[road(0,1,[[17,0],[23,-3]]),road(0,2,[[-4,0],[-12,-4]])],forts:[[22,-2],[-12,-5]],
  labels:[['Bridge perimeter',9,1,'land'],['Lower Rhine',-25,14,'water']],note:'The north-end bridge perimeter is backed by a broad river bend, with dense city streets north of the water and open polder on the south bank.'
 },
 'market-04-nijmegen':{
  size:42,towns:[[27,25,1],[2,7,2],[15,-23,2]],front:['y',19,1],
  rivers:[river('Waal',[[-44,-5],[-31,-10],[-18,-11],[-7,-5],[2,-3],[11,-6],[20,-13],[31,-15],[44,-10]],2.0)],
  patches:[patch('hill',[28,20,13,10],'Groesbeek heights'),patch('forest',[36,7,6,13],'Reichswald edge'),patch('urban',[0,8,12,7]),patch('urban',[15,-23,6,5]),patch('swamp',[-18,-22,17,5])],
  bridges:[[-12,-8],[11,-6]],roads:[road(0,1,[[20,20],[12,12]]),road(1,2,[[9,0],[11,-6],[15,-15]])],forts:[[7,1],[19,-18]],
  marine:[[-29,-9],[-25,-11],[-20,-11],[-16,-10],[-12,-8],[-8,-5]],
  labels:[['Waal assault crossing',-23,-16,'water'],['Groesbeek heights',27,25,'land']],note:'The Waal makes a broad bend north of Nijmegen. West-bank assault boats complement two bridge approaches, while Groesbeek rises to the southeast.'
 },
 'market-05-oosterbeek':{
  size:40,towns:[[-12,-9,1],[-8,25,1],[29,-9,2]],front:['evacuation',0,0],
  rivers:[river('Lower Rhine',[[-42,14],[-29,9],[-15,7],[0,11],[15,16],[29,14],[42,5]],1.6)],
  patches:[patch('forest',[-24,-16,15,12],'Oosterbeek woods'),patch('hill',[-9,-17,12,10]),patch('urban',[-12,-9,5,4]),patch('urban',[29,-9,9,7]),patch('swamp',[9,25,13,5]),patch('grass',[-15,0,16,5])],
  roads:[road(0,2,[[0,-12],[15,-11]])],forts:[[17,-7]],ferries:[[-23,8],[-19,7],[-15,7],[-11,8],[-7,9],[-3,10]],evacuees:[[-26,-3],[-23,-3],[-20,-3],[-17,-3],[-14,-3],[-11,-3],[-8,-3],[-5,-3],[-2,-3],[1,-3]],
  labels:[['Oosterbeek perimeter',-17,-14,'land'],['Driel evacuation bank',-8,28,'land']],note:'A wooded north-bank perimeter faces the sweeping Lower Rhine bend. The Driel landing area is across the river; there is no bridge through the evacuation sector.'
 },
 // ---- Alexander, 334–326 BCE (a map is 2×size wide and 1.6×size high: r stays within ±0.8 size)
 'alexander-01-granicus':{
  size:38,towns:[[-14,4,1],[12,-4,2],[26,-16,2],[24,16,2]],front:['x',2,-1],
  sea:{axis:'y',side:-1,points:[[-40,-27],[-10,-28],[15,-26],[40,-28]]},
  rivers:[river('Granicus',[[2,32],[-1,20],[3,9],[0,-2],[4,-13],[1,-24],[3,-31]],1.3)],
  patches:[patch('hill',[13,2,5,14],'Steep eastern bank'),patch('hill',[27,-15,6,4]),patch('forest',[-30,-17,8,5]),patch('forest',[30,22,7,5]),patch('swamp',[-6,-22,5,2])],
  bridges:[[1,-6],[2,13]],roads:[road(0,1,[[-12,-2],[1,-6]]),road(1,2,[[19,-10]]),road(0,3,[[-10,14],[2,13],[14,16]])],forts:[[8,-7],[8,8]],
  labels:[['Propontis',0,-29,'water'],['Steep eastern bank',14,4,'land']],note:'The Granicus runs north to the Propontis. Persian cavalry held the steep eastern bank above two fords, with their camp and the road to Zeleia on the ground behind.'
 },
 'alexander-02-issus':{
  size:38,towns:[[-6,22,1],[-14,-6,2],[2,-20,2],[22,-8,2]],front:['y',2,1],
  sea:{axis:'x',side:-1,points:[[-32,-28],[-10,-30],[10,-27],[32,-29]]},
  rivers:[river('Pinarus',[[40,3],[28,1],[16,4],[4,1],[-8,3],[-20,0],[-31,2]],1.2)],
  patches:[patch('mountain',[39,0,3,34]),patch('hill',[27,-4,7,24],'Amanus foothills'),patch('forest',[14,20,7,5]),patch('grass',[-16,14,8,6])],
  bridges:[[-18,0],[2,1],[18,3]],roads:[road(0,1,[[-12,12],[-18,0]]),road(1,2,[[-6,-14]]),road(0,3,[[10,12],[18,3]]),road(3,2,[[12,-16]])],forts:[[-10,-3],[7,-3]],
  labels:[['Gulf of Issus',-33,-8,'water'],['Amanus foothills',28,-15,'land']],note:'A coastal strip between the Gulf of Issus and the Amanus foothills, cut by the Pinarus. Darius held the north bank and stockaded its gentler stretches.'
 },
 'alexander-03-gates':{
  size:34,towns:[[-2,22,1],[0,2,2],[0,-14,2],[-8,-24,2]],front:['y',12,1],
  patches:[patch('mountain',[-29,0,8,30]),patch('mountain',[-12,2,9,4]),patch('mountain',[9,2,6,4]),patch('mountain',[11,-7,2,13]),patch('mountain',[31,0,6,30]),
   patch('hill',[-15,-12,4,10]),patch('forest',[19,-4,4,10],'Shepherd’s track'),patch('hill',[19,12,4,6]),patch('forest',[-12,20,5,4])],
  roads:[road(0,1,[[0,12]]),road(1,2,[[0,-6]]),road(2,3,[[-4,-20]]),road(0,2,[[12,20],[19,8],[19,-12],[8,-17]])],forts:[[-3,6],[3,6]],
  labels:[['Persian Gates',0,7,'land'],['Shepherd’s track',19,-6,'land']],note:'A walled defile in the Zagros with steep slopes on both sides. A rough track over the eastern heights leads around the wall toward the Persian camp.'
 },
 'alexander-04-hydaspes':{
  size:40,towns:[[-18,0,1],[18,10,2],[14,-20,2]],front:['x',1,-1],
  rivers:[river('Hydaspes',[[-2,-34],[2,-22],[-1,-10],[3,2],[0,14],[4,26],[1,34]],1.9)],
  patches:[patch('forest',[-8,-22,6,5],'Wooded headland'),patch('hill',[-30,-22,8,8]),patch('swamp',[11,24,6,4]),patch('forest',[30,-6,6,8]),patch('grass',[-20,18,8,6])],
  bridges:[[1,-20],[2,8]],roads:[road(0,1,[[-8,6],[2,8]]),road(0,2,[[-10,-12],[1,-20]]),road(2,1,[[18,-6]])],forts:[[8,7],[13,16]],
  labels:[['Wooded headland',-9,-28,'land'],['Flooded east bank',11,28,'land']],note:'The Hydaspes ran high with the monsoon rains. Porus watched the ford opposite the Macedonian camp; a wooded headland upstream hid a second crossing.'
 },
 // ---- Edward III, 1346–47
 'crecy-01-caen':{
  size:34,towns:[[-24,-14,1],[-4,-12,2],[2,12,2],[26,10,2]],front:['x',-14,-1],
  rivers:[river('Orne',[[4,30],[8,20],[12,11],[16,4],[24,-4],[36,-12]],1.4),river('Odon',[[-36,4],[-22,3],[-10,1],[2,0],[16,4]],.8)],
  patches:[patch('urban',[-4,-12,8,5]),patch('urban',[2,12,6,4]),patch('urban',[26,10,4,3]),patch('swamp',[20,22,8,4],'Orne meadows'),patch('forest',[-28,18,7,6]),patch('hill',[-12,-24,12,3])],
  bridges:[[-2,0],[-20,3],[14,8]],roads:[road(0,1,[[-14,-12]]),road(1,2,[[-2,0]]),road(2,3,[[14,8]])],forts:[[2,-20],[-2,5]],
  labels:[['Caen castle',2,-23,'land'],['Île Saint-Jean',2,17,'land']],note:'The old town and castle stand north of the Odon; the island quarter of Saint-Jean lies between the Odon and the Orne, reached by the Saint-Pierre bridge.'
 },
 'crecy-02-blanchetaque':{
  size:36,towns:[[-8,20,1],[-10,-10,2],[-22,-20,2],[20,-14,2]],front:['y',1,1],
  sea:{axis:'x',side:-1,points:[[-30,-30],[0,-28],[30,-31]]},
  rivers:[river('Somme',[[-30,0],[-18,-2],[-6,1],[6,-1],[18,2],[30,0],[40,3]],2.2)],
  patches:[patch('swamp',[-14,-5,10,2],'Tidal flats'),patch('swamp',[-14,6,10,2]),patch('forest',[10,-24,14,4],'Forest of Crécy'),patch('hill',[12,20,10,5])],
  bridges:[[-10,0],[24,1]],roads:[road(0,1,[[-9,8],[-10,0]]),road(1,2,[[-16,-16]]),road(1,3,[[4,-12]]),road(0,3,[[14,12],[24,1]])],forts:[[-8,-5],[24,-5]],
  labels:[['Bay of the Somme',-33,-6,'water'],['Blanchetaque ford',-15,0,'water'],['Forest of Crécy',10,-25,'land']],note:'The wide tidal Somme between Abbeville and the sea could be waded only at low tide over the white chalk bottom of Blanchetaque. The Abbeville bridge upstream was held.'
 },
 'crecy-03-crecy':{
  size:34,towns:[[-8,-2,1],[22,12,2],[20,-14,2]],front:['perimeter',0,0],
  rivers:[river('Maye',[[-36,22],[-20,19],[-8,21],[6,24],[20,26],[36,24]],.7)],
  patches:[patch('hill',[-9,-2,6,12],'Crécy ridge'),patch('forest',[-28,0,7,22],'Forest of Crécy'),patch('hill',[24,14,6,4]),patch('forest',[30,-22,6,4])],
  bridges:[[-20,19]],roads:[road(1,0,[[8,6]]),road(2,0,[[6,-10]])],forts:[[-4,-7],[-3,3]],
  labels:[['Vallée des Clercs',8,2,'land'],['Forest of Crécy',-28,-12,'land']],note:'The English stood on the slope between Crécy and Wadicourt, the windmill on the crest and the Forest of Crécy behind them. The French came up the valley from the Abbeville road.'
 },
 'crecy-04-calais':{
  size:36,towns:[[-2,12,1],[-24,-6,2],[6,-14,2],[14,-20,2]],front:['y',2,1],
  sea:{axis:'y',side:-1,points:[[-40,-25],[0,-23],[40,-26]]},
  rivers:[river('Nieulay stream',[[-22,30],[-20,18],[-17,6],[-15,-6],[-13,-24]],.7)],
  patches:[patch('swamp',[2,-4,14,4],'Calais marshes'),patch('swamp',[-6,20,8,4]),patch('hill',[-30,-18,6,5],'Sangatte heights'),patch('urban',[6,-14,7,4]),patch('forest',[18,22,10,5])],
  bridges:[[-16,-4]],roads:[road(0,2,[[2,-2]]),road(0,1,[[-10,6],[-16,-4]]),road(2,3,[[10,-18]])],forts:[[4,-9],[12,-11],[15,-16]],
  labels:[['The Channel',0,-27,'water'],['Calais marshes',2,-2,'land'],['Sangatte heights',-30,-22,'land']],note:'Calais was ringed by marsh and water; the English siege town of Villeneuve-la-Hardie stood on firmer ground to the south. The Nieulay bridge was the way in from Sangatte.'
 },
 // ---- Napoleon in Germany, 1813
 'germany-01-lutzen':{
  size:34,towns:[[2,-2,1],[-18,18,2],[16,20,2]],front:['areas',[[0,-1,10,9]]],
  rivers:[river('Flossgraben',[[-36,10],[-20,8],[-6,11],[8,9],[22,12],[36,10]],.6)],
  patches:[patch('urban',[-6,-6,2,2]),patch('urban',[6,-8,2,2]),patch('urban',[-6,6,2,2]),patch('forest',[28,-18,6,5]),patch('hill',[-24,22,4,3])],
  bridges:[[-14,9],[4,10],[20,11]],roads:[road(1,0,[[-10,8]]),road(2,0,[[10,8]])],forts:[[-4,2],[6,2]],
  labels:[['Großgörschen',-6,7,'land'],['Rahna',7,-9,'land'],['Lützen',0,-24,'land']],note:'Ney’s corps was camped in four villages south of Lützen, Kaja among them, when the Allies attacked across the Flossgraben from the south.'
 },
 'germany-02-bautzen':{
  size:38,towns:[[-24,4,1],[9,4,2],[22,-12,2],[14,-24,2]],front:['x',1,-1],
  rivers:[river('Spree',[[-2,-32],[2,-20],[-2,-8],[2,2],[-1,14],[3,24],[0,32]],1.1)],
  patches:[patch('hill',[22,-10,7,6],'Kreckwitz heights'),patch('urban',[9,4,5,4]),patch('hill',[24,18,8,6],'Southern hills'),patch('forest',[-28,-20,8,6]),patch('swamp',[-6,-12,3,6])],
  bridges:[[2,4],[1,-22],[2,20]],roads:[road(0,1,[[-8,4],[2,4]]),road(1,2,[[16,-6]]),road(0,3,[[-10,-14],[1,-22]]),road(3,2,[[18,-18]])],forts:[[16,-6],[14,12],[6,-18]],
  labels:[['Kreckwitz heights',22,-17,'land'],['Southern hills',25,24,'land']],note:'Bautzen stands on a rise east of the Spree. Behind it the Allies held a line of fortified heights, from Kreckwitz and Preititz in the north to the hills in the south.'
 },
 'germany-03-dresden':{
  size:36,towns:[[2,-12,1],[-24,6,2],[4,10,2],[22,8,2]],front:['y',-8,-1],
  rivers:[river('Elbe',[[-40,-22],[-26,-19],[-12,-23],[0,-20],[14,-24],[28,-20],[40,-23]],1.8),river('Weißeritz',[[-14,32],[-12,20],[-16,10],[-12,0],[-14,-10],[-12,-22]],1)],
  patches:[patch('urban',[2,-13,9,4]),patch('hill',[4,12,9,4],'Räcknitz heights'),patch('hill',[-26,10,7,6]),patch('forest',[-11,6,2,8]),patch('hill',[24,12,6,4])],
  bridges:[[-13,-4],[-14,16],[0,-20]],roads:[road(0,1,[[-13,-4]]),road(0,2,[[3,-2]]),road(0,3,[[16,-4]])],forts:[[-6,-10],[10,-10]],
  labels:[['Augustus Bridge',0,-24,'water'],['Räcknitz heights',4,15,'land'],['Weißeritz gorge',-13,4,'land']],note:'Dresden lies on the south bank of the Elbe. The Allied army stood in an arc on the heights south of the city, its left cut off from the rest by the deep valley of the Weißeritz.'
 },
 'germany-04-leipzig':{
  size:36,towns:[[8,0,1],[-28,-2,1],[8,-20,2],[26,-6,2],[16,18,2]],front:['areas',[[8,0,11,8],[-12,-1,8,2.5],[-28,-2,9,10]]],
  rivers:[river('Pleisse',[[-8,30],[-6,18],[-9,6],[-6,-6],[-8,-18],[-6,-30]],.7),river('Elster',[[-18,30],[-16,18],[-19,6],[-16,-6],[-18,-18],[-16,-30]],1.1)],
  patches:[patch('urban',[8,0,7,5]),patch('swamp',[-12,14,3,10],'Elster meadows'),patch('swamp',[-12,-14,3,9]),patch('forest',[0,-12,4,3],'Rosental'),patch('hill',[20,22,6,4])],
  bridges:[[-7,0],[-17,0]],roads:[road(0,1,[[-7,0],[-17,0]]),road(2,0,[[6,-10]]),road(3,0,[[16,-2]]),road(4,0,[[12,10]])],forts:[[14,-6],[14,6]],
  evacuees:[[2,-4],[5,-4],[8,-4],[11,-4],[14,-4],[2,4],[5,4],[8,4],[11,4],[14,4]],
  labels:[['Lindenau causeway',-12,-3,'land'],['Rosental',0,-15,'land']],note:'Leipzig’s only way west was the causeway through the Elster and Pleisse meadows to Lindenau, over a single bridge across the Elster.'
 },
 // ---- Hannibal, 218–217 BCE
 'hannibal-01-alps':{
  size:34,towns:[[0,20,1],[-9,2,2],[22,-10,2],[-2,-21,2]],front:['y',12,1],
  rivers:[river('Mountain torrent',[[22,27],[18,16],[20,6],[16,-4],[18,-14],[15,-27]],1.0)],
  patches:[patch('mountain',[-31,0,7,30]),patch('mountain',[33,0,5,30]),patch('mountain',[-19,-2,4,3]),patch('mountain',[6,-1,5,3]),patch('hill',[-9,3,5,5],'Heights above the road'),
   patch('forest',[-16,16,5,4]),patch('forest',[10,18,5,4]),patch('forest',[8,-22,5,4]),patch('hill',[-2,-21,7,4])],
  bridges:[[17,-8],[19,10]],roads:[road(0,1,[[-1,12],[-4,6]]),road(1,3,[[-5,-6],[-3,-14]]),road(1,2,[[-2,-6],[10,-8],[17,-8]])],forts:[[-6,4],[20,-5]],
  labels:[['Heights above the road',-12,9,'land'],['Road to the pass',-2,-26,'land']],note:'A narrow Alpine valley below the pass. Heights on the west command the road where it squeezes through a defile; the Allobroges’ town lies across the mountain torrent to the east. Hannibal’s exact route over the Alps is still disputed.'
 },
 'hannibal-02-ticinus':{
  size:36,towns:[[-24,2,1],[-4,-4,2],[20,0,2],[24,-16,2]],front:['x',-14,-1],
  rivers:[river('Ticinus',[[10,-30],[13,-18],[9,-6],[12,6],[9,18],[11,26]],1.3),river('Po',[[-38,25],[-20,27],[0,24],[11,26],[24,25],[38,27]],1.8)],
  patches:[patch('forest',[-12,14,8,5]),patch('swamp',[4,21,6,3]),patch('hill',[28,-20,6,5]),patch('forest',[26,12,6,6]),patch('forest',[-26,-18,7,5])],
  bridges:[[11,0],[13,-18]],roads:[road(0,1,[[-14,-2]]),road(1,2,[[4,-2],[11,0]]),road(2,3,[[24,-8]])],forts:[[0,-8],[16,2]],
  labels:[['Plain west of the Ticinus',-6,8,'land'],['Scipio’s bridge',11,-4,'water']],note:'The Ticinus runs south into the Po. Scipio bridged it and crossed west onto the open plain, leaving his camp behind him on the east bank.'
 },
 'hannibal-03-trebia':{
  size:34,towns:[[-8,0,1],[22,2,2],[20,-17,2]],front:['areas',[[-10,1,8,12]]],
  rivers:[river('Trebia',[[6,-28],[10,-18],[7,-6],[10,6],[7,18],[9,28]],1.3)],
  patches:[patch('forest',[-2,15,7,2],'Mago’s stream bed'),patch('hill',[-24,-12,6,6]),patch('swamp',[16,18,6,4]),patch('forest',[26,-6,5,6])],
  bridges:[[8,-12],[9,10]],roads:[road(1,0,[[9,10],[0,4]]),road(2,0,[[8,-12],[-2,-6]])],forts:[[-3,-3],[-3,4]],
  labels:[['Mago’s stream bed',-2,19,'land'],['Carthaginian line',-8,-6,'land']],note:'The Trebia flows north to the Po between the two camps. Hannibal’s army waited on the west bank; Mago’s ambush lay hidden in an overgrown stream bed to the south.'
 },
 'hannibal-04-trasimene':{
  size:36,towns:[[2,-16,1],[-24,4,2],[-2,6,2],[22,2,2]],front:['y',-6,-1],
  sea:{axis:'y',side:1,points:[[-40,10],[-28,12],[-14,14],[0,15],[14,13],[28,10],[40,12]]},
  patches:[patch('hill',[2,-16,30,7],'Hills above the lake'),patch('mountain',[-30,-2,6,6]),patch('forest',[16,-6,6,3]),patch('forest',[-12,-4,5,2]),patch('hill',[24,-4,5,4])],
  roads:[road(1,2,[[-12,8]]),road(2,3,[[10,6]]),road(0,2,[[0,-6]]),road(0,1,[[-14,-10],[-22,-4]])],forts:[[-16,6],[12,4]],
  labels:[['Lake Trasimene',0,20,'water'],['Hills above the lake',-6,-22,'land'],['Borghetto defile',-30,8,'land']],note:'The road along the north shore of Lake Trasimene enters a long valley through a narrow defile at Borghetto, with hills close above it. Hannibal hid his army on those hills.'
 },
 // ---- Caesar’s civil war, 49–46 BCE
 'caesar-01-ilerda':{
  size:36,towns:[[-24,-2,1],[-6,-6,2],[6,10,2],[24,14,2]],front:['x',-14,-1],
  rivers:[river('Sicoris',[[14,-30],[17,-18],[13,-6],[16,4],[13,16],[16,30]],1.3)],
  patches:[patch('hill',[-6,-6,5,4],'Hill before Ilerda'),patch('urban',[6,-4,3,3]),patch('hill',[6,10,6,5]),patch('hill',[26,18,6,4]),patch('forest',[-26,16,7,5]),patch('swamp',[-4,22,6,3])],
  bridges:[[15,-2],[17,-18]],roads:[road(0,1,[[-14,-4]]),road(1,2,[[4,-2],[6,4]]),road(2,3,[[10,0],[15,-2],[22,6]])],forts:[[-2,-8],[8,6],[20,10]],
  labels:[['Ilerda',6,-9,'land'],['Caesar’s crossing',20,-20,'water']],note:'Ilerda stands on the west bank of the Sicoris with a stone bridge to the east bank. A hill lies between the town and Caesar’s camp, and the road south to the Ebro runs on the far bank.'
 },
 'caesar-02-dyrrhachium':{
  size:36,towns:[[2,-6,1],[22,20,1],[-16,-4,2],[-14,16,2],[-12,-22,2]],front:['areas',[[2,-6,12,9],[12,8,5,8],[22,20,10,7]]],
  sea:{axis:'x',side:-1,points:[[-30,-28],[-10,-27],[0,-26],[10,-25],[30,-27]]},
  rivers:[river('Genusus',[[-26,26],[-10,24],[4,22],[12,14],[24,10],[38,12]],1.2)],
  patches:[patch('hill',[-16,-4,6,5],'Petra'),patch('hill',[4,-8,8,5]),patch('forest',[24,-10,8,6]),patch('swamp',[-6,10,6,3]),patch('hill',[28,22,6,4])],
  bridges:[[14,13]],roads:[road(0,1,[[10,2],[14,13]]),road(2,0,[[-6,-6]]),road(3,0,[[-4,8]]),road(4,2,[[-14,-14]])],forts:[[-6,-14],[-8,-4],[-6,6],[8,-14]],
  evacuees:[[-4,-10],[-1,-10],[2,-10],[5,-10],[8,-10],[-4,-2],[-1,-2],[2,-2],[5,-2],[8,-2]],
  labels:[['Caesar’s lines',-6,-17,'land'],['Adriatic',-32,0,'water'],['Ford of the Genusus',18,10,'water']],note:'Caesar walled Pompey into a stretch of coast south of Dyrrhachium with a long line of forts. Pompey broke the southern end of the lines by the sea; Caesar’s way out ran south-east over the Genusus toward Apollonia.'
 },
 'caesar-03-pharsalus':{
  size:36,towns:[[-24,2,1],[2,-4,2],[4,16,2],[24,4,2]],front:['x',-12,-1],
  rivers:[river('Enipeus',[[-38,-22],[-24,-20],[-10,-23],[4,-20],[18,-23],[38,-21]],1.2)],
  patches:[patch('hill',[24,4,7,6],'Pompey’s camp hill'),patch('hill',[-30,18,6,6]),patch('forest',[30,-16,6,4]),patch('swamp',[-6,-16,6,2])],
  bridges:[[10,-21]],roads:[road(0,1,[[-12,0]]),road(1,3,[[14,2]]),road(0,2,[[-12,12]]),road(2,3,[[16,12]])],forts:[[20,2],[26,8]],
  labels:[['Plain of Pharsalus',-4,6,'land'],['Pompey’s camp',24,12,'land']],note:'An open plain south of the Enipeus. Pompey’s right rested on the river, his cavalry massed on the open ground of his left, and his camp stood on rising ground behind his line. The exact site of the battle is still debated.'
 },
 'caesar-04-thapsus':{
  size:36,towns:[[14,-16,1],[8,14,2],[-24,20,2],[-26,-18,2]],front:['areas',[[14,-16,14,10]]],
  sea:{axis:'x',side:1,points:[[-30,26],[-14,27],[0,26],[14,28],[30,27]]},lakes:[[-16,-2,9,8,'Salt lagoon']],
  patches:[patch('urban',[22,-22,3,3]),patch('swamp',[-16,-2,12,11]),patch('hill',[-26,20,6,4]),patch('forest',[0,24,6,3]),patch('forest',[-4,-22,6,3])],
  roads:[road(0,1,[[12,0]]),road(1,2,[[-8,18]]),road(0,3,[[0,-14],[-14,-16]])],forts:[[4,10],[12,10],[-20,16],[-22,-14]],
  labels:[['Salt lagoon',-16,-12,'water'],['Thapsus',22,-26,'land'],['Mediterranean',32,0,'water']],note:'Thapsus stood on the coast with a salt lagoon behind it, leaving only narrow strips of firm ground between the lagoon and the sea. Scipio drew up on the southern strip; Juba and Afranius camped beyond the lagoon.'
 },
 // ---- Richard I in the Holy Land, 1191–92
 'crusade-01-acre':{
  size:36,towns:[[12,-4,1],[-8,-8,2],[-20,0,2],[-16,10,2]],front:['x',2,1],
  sea:{axis:'x',side:-1,points:[[-30,-30],[-14,-30],[-4,-28],[6,-28],[12,-24],[16,-6],[20,14],[30,36]]},
  rivers:[river('Belus',[[36,8],[24,12],[12,15],[4,17],[-2,19]],1.0)],
  patches:[patch('urban',[-18,0,7,8]),patch('hill',[12,-4,5,4],'The Toron'),patch('hill',[30,-14,6,8],'Saladin’s hills'),patch('swamp',[14,10,6,2]),patch('forest',[28,4,6,3])],
  bridges:[[18,13]],roads:[road(0,1,[[2,-6]]),road(1,2,[[-14,-4]]),road(2,3,[[-18,6]])],forts:[[-12,-6],[-14,4],[-10,-13]],
  labels:[['Bay of Acre',4,24,'water'],['The Toron',12,-10,'land'],['Saladin’s hills',30,-23,'land']],note:'Acre stands on a point of land with the sea to the west and the Bay of Acre to the south. The crusader camp spread over the low hill of the Toron to the east, with Saladin’s army on the hills beyond.'
 },
 'crusade-02-arsuf':{
  size:38,towns:[[-18,-18,1],[-2,8,2],[8,-4,2],[-16,20,2]],front:['areas',[[-18,-12,9,14]]],
  sea:{axis:'x',side:-1,points:[[-32,-28],[-16,-27],[0,-26],[16,-27],[32,-28]]},
  patches:[patch('forest',[22,6,12,16],'Forest of Arsuf'),patch('hill',[30,-20,6,6]),patch('swamp',[-20,6,4,4]),patch('urban',[-16,20,3,3])],
  roads:[road(0,3,[[-20,0],[-18,12]]),road(0,1,[[-10,-4]]),road(1,2,[[4,0]]),road(1,3,[[-10,14]])],forts:[[2,10],[10,-2]],
  labels:[['Forest of Arsuf',22,-8,'land'],['Coast road',-22,4,'land'],['Mediterranean',-33,-6,'water']],note:'The crusader army marched south along the coast road with the fleet offshore. Saladin attacked from the plain on its landward side, with the Forest of Arsuf behind his army.'
 },
 'crusade-03-caravan':{
  size:36,towns:[[-24,-14,1],[0,0,2],[-4,18,2],[20,10,2]],front:['x',-14,-1],ground:'desert',
  lakes:[[5,-4,1.7,1.3,'Round Cistern']],
  patches:[patch('hill',[24,-14,8,6],'Judean foothills'),patch('hill',[-26,16,6,5]),patch('forest',[10,24,5,3]),patch('hill',[-6,-14,12,2])],
  roads:[road(0,1,[[-12,-8]]),road(1,2,[[-2,10]]),road(1,3,[[10,6]])],
  labels:[['Road from Egypt',-6,26,'land'],['Judean foothills',24,-22,'land'],['Round Cistern',5,-7,'water']],note:'Dry, open country south-west of the Judean hills, crossed by the caravan road from Egypt. The caravan halted for water at the Round Cistern.'
 },
 'crusade-04-jaffa':{
  size:34,towns:[[-10,4,1],[-16,-12,1],[16,-4,2],[12,16,2]],front:['areas',[[-10,4,8,7],[-16,-12,8,7],[-14,-4,5,6]]],
  sea:{axis:'x',side:-1,points:[[-28,-24],[-12,-26],[0,-23],[12,-25],[28,-24]]},
  patches:[patch('urban',[-16,-12,5,4]),patch('hill',[-10,4,4,3]),patch('forest',[6,-12,6,4],'Orchards'),patch('hill',[24,8,6,8]),patch('swamp',[-4,18,5,3])],
  roads:[road(2,0,[[2,2]]),road(3,0,[[0,12]]),road(0,1,[[-14,-4]])],forts:[[-6,0],[-6,8]],
  labels:[['Jaffa harbour',-27,-18,'water'],['Orchards',6,-18,'land']],note:'Jaffa stands on the coast; Richard camped outside the walls on the landward side with a fence of tent pegs before his line. Saladin’s army lay inland to the east.'
 },
 // ---- Robert the Bruce, 1307–14
 'bruce-01-loudoun':{
  size:32,towns:[[0,-4,1],[-14,14,2],[16,14,2]],front:['areas',[[0,-7,10,7]]],
  rivers:[river('West ditch',[[-16,8],[-10,8],[-4,8]],1.0),river('East ditch',[[4,8],[10,8],[16,8]],1.0),river('River Irvine',[[-34,22],[-18,20],[-4,23],[10,21],[24,23],[34,21]],1.0)],
  patches:[patch('swamp',[-14,2,7,6],'Bog'),patch('swamp',[14,2,7,6]),patch('hill',[0,-16,6,5],'Loudoun Hill'),patch('forest',[-24,-14,6,6]),patch('forest',[26,-12,6,6])],
  bridges:[[-20,20]],roads:[road(1,0,[[-6,12],[0,6]]),road(2,0,[[8,12],[0,6]])],forts:[[-3,2],[3,2]],
  labels:[['Loudoun Hill',0,-22,'land'],['Bog',-20,8,'land']],note:'Bruce took his stand on the road below Loudoun Hill, where bog lay on both sides, and dug ditches out from the bog to narrow the firm ground the English knights had to cross.'
 },
 'bruce-02-perth':{
  size:34,towns:[[-24,4,1],[-2,2,2],[8,-8,2],[27,6,2]],front:['x',-14,-1],
  rivers:[river('Tay',[[18,-28],[20,-16],[18,-4],[20,8],[18,20],[20,28]],1.6),river('Town ditch',[[19,-17],[6,-18],[-6,-12],[-9,-2],[-8,8],[0,15],[18,15]],1.0)],
  patches:[patch('urban',[6,-6,8,7]),patch('grass',[2,22,8,4],'South Inch'),patch('grass',[-2,-24,8,3],'North Inch'),patch('forest',[-26,-16,7,6]),patch('hill',[30,-16,5,8],'Kinnoull Hill'),patch('swamp',[-20,18,6,3])],
  bridges:[[-9,-2],[3,15],[19,6]],roads:[road(0,1,[[-14,2],[-9,-2]]),road(1,2,[[2,-4]]),road(2,3,[[14,2],[19,6]])],forts:[[-5,-4],[-4,8],[2,-12]],
  labels:[['North Inch',-2,-24,'land'],['South Inch',2,24,'land'],['Kinnoull Hill',30,-24,'land'],['Wading place',-14,-4,'water']],note:'Perth was walled and ringed by a deep water-filled ditch, with the Tay along its eastern side. Bruce’s men waded the ditch on a dark winter night.'
 },
 'bruce-03-edinburgh':{
  size:32,towns:[[-20,-14,1],[-4,2,2],[8,2,2],[24,4,2]],front:['areas',[[-20,-14,10,8]]],
  rivers:[river('Water of Leith',[[-32,-20],[-16,-22],[0,-21],[16,-24],[32,-22]],1.2)],
  patches:[patch('hill',[6,3,18,4],'Castle ridge'),patch('mountain',[-4,-5,8,2]),patch('mountain',[-11,3,2,6]),patch('mountain',[-4,9,8,2]),patch('forest',[-5,-5,1.2,3],'Randolph’s climb'),
   patch('swamp',[6,-12,8,3]),patch('urban',[22,4,6,4]),patch('forest',[-24,14,6,6]),patch('hill',[26,-14,6,5],'Calton Hill')],
  bridges:[[-26,-21]],roads:[road(0,1,[[-8,-10],[-5,-5]]),road(2,1,[[2,2]]),road(3,2,[[16,3]]),road(0,3,[[-6,-17],[18,-16],[22,-4]])],forts:[[-1,0],[4,4]],
  labels:[['Castle rock',-12,-7,'land'],['Castle ridge',14,8,'land'],['Calton Hill',26,-20,'land']],note:'Edinburgh Castle stands on a rock with sheer cliffs on three sides; the easy way up is along the ridge from the east, where the town lies. Randolph’s climbers went up the north face.'
 },
 'bruce-04-bannockburn':{
  size:36,towns:[[-20,-10,1],[-6,14,2],[16,-2,2],[18,-18,2]],front:['x',-10,-1],
  rivers:[river('Bannock Burn',[[-38,8],[-24,6],[-12,8],[0,7],[10,4],[22,7],[30,4]],1.1),river('Pelstream',[[-2,-24],[8,-20],[18,-24],[30,-22]],1.0),river('Forth',[[30,-30],[31,-16],[29,-4],[32,8],[30,18],[34,30]],1.8)],
  patches:[patch('forest',[-22,-8,9,8],'New Park'),patch('swamp',[18,-8,8,5],'The carse'),patch('hill',[-28,-22,5,4],'Gillies’ Hill'),patch('hill',[-14,-24,5,3])],
  bridges:[[-10,8],[-2,7],[14,5],[10,-21]],roads:[road(0,1,[[-14,2],[-10,8]]),road(1,2,[[4,10],[14,5]]),road(0,2,[[-4,-6],[8,-4]]),road(2,3,[[18,-10]])],forts:[[12,-2],[20,-14]],
  labels:[['The carse',20,-12,'land'],['Gillies’ Hill',-28,-17,'land'],['Road to Stirling Castle',-12,-27,'land']],note:'The Roman road crosses the Bannock Burn south of the New Park. The English army spent the night on the carse, the wet low ground between the Bannock Burn, the Pelstream and the Forth.'
 },
 // ---- Bonaparte in Italy, 1796–97
 'italy-01-lodi':{
  size:34,towns:[[-18,0,1],[10,2,2],[12,-12,2],[26,6,2]],front:['x',-1,-1],
  rivers:[river('Adda',[[0,-28],[3,-16],[0,-4],[2,8],[-1,18],[2,28]],1.6)],
  patches:[patch('urban',[-18,0,6,5]),patch('swamp',[-4,16,4,6]),patch('forest',[18,-22,6,4]),patch('hill',[12,-12,4,3]),patch('forest',[22,18,6,4])],
  bridges:[[1,1],[2,-20]],roads:[road(0,1,[[-6,0],[1,1]]),road(1,3,[[18,4]]),road(1,2,[[12,-4]]),road(0,2,[[-8,-16],[2,-20],[10,-18]])],forts:[[7,-2],[8,6]],
  labels:[['Bridge of Lodi',1,-4,'water'],['Cavalry ford',2,-24,'water']],note:'Lodi stands on the west bank of the Adda; a long wooden bridge led across to the Austrian rearguard and its guns on the east bank. French cavalry crossed by a ford upstream.'
 },
 'italy-02-castiglione':{
  size:36,towns:[[-24,-2,1],[-6,14,2],[6,-16,2],[16,2,2],[20,22,1]],front:['areas',[[-24,-2,12,18],[20,22,7,5]]],
  rivers:[river('Chiese',[[-34,-28],[-31,-14],[-34,0],[-30,14],[-33,28]],1.0)],
  patches:[patch('hill',[6,-16,14,6],'Solferino hills'),patch('hill',[-6,14,3,3],'Monte Medolano'),patch('forest',[-14,-20,6,4]),patch('forest',[30,12,5,5])],
  bridges:[[-31,-14]],roads:[road(0,1,[[-14,6]]),road(0,3,[[-6,0]]),road(0,2,[[-10,-10]]),road(4,3,[[18,12]])],forts:[[-4,12],[4,-10],[14,-2]],
  labels:[['Solferino hills',6,-24,'land'],['Plain of Medole',4,10,'land']],note:'Castiglione lies at the foot of the morainic hills south of Lake Garda. Wurmser’s line ran from the hills at Solferino across the plain to the knoll of Monte Medolano.'
 },
 'italy-03-arcole':{
  size:36,towns:[[-20,14,1],[-12,-12,2],[2,4,2],[18,-2,2]],front:['areas',[[-20,16,10,7]]],
  rivers:[river('Adige',[[-38,22],[-24,25],[-10,22],[4,25],[18,22],[38,24]],1.8),river('Alpone',[[8,-30],[11,-18],[8,-6],[11,4],[9,14],[10,22]],1.1)],
  patches:[patch('swamp',[-8,-2,22,12],'Arcole marshes'),patch('swamp',[24,10,10,6]),patch('grass',[-17,0,1.6,12]),patch('grass',[-6,13,12,1.6]),patch('grass',[4,8,1.6,5]),patch('forest',[-28,-18,6,6]),patch('hill',[26,-18,6,6])],
  bridges:[[-24,24],[10,4],[9,16]],roads:[road(0,1,[[-17,6],[-16,-6]]),road(0,2,[[-6,13],[4,10]]),road(2,3,[[10,4]]),road(0,3,[[0,16],[9,16],[16,10]])],forts:[[0,0],[14,-4],[-10,-8]],
  labels:[['Arcole marshes',-4,-6,'land'],['Dike road',-6,10,'land']],note:'North of the Adige at Ronco the ground was marsh, crossed only by raised dike roads. One led north toward Porcile, the other east along the Adige to the bridge over the Alpone at Arcole.'
 },
 'italy-04-rivoli':{
  size:34,towns:[[0,0,1],[-2,-20,2],[22,-6,2],[-24,12,2]],front:['areas',[[0,0,10,8]]],
  rivers:[river('Adige',[[28,-28],[30,-16],[27,-4],[30,8],[27,20],[29,28]],1.6)],
  patches:[patch('mountain',[-6,-26,20,4],'Monte Baldo'),patch('hill',[-2,-18,10,5],'Trambasore heights'),patch('mountain',[20,8,4,10]),patch('hill',[0,0,8,6],'Rivoli plateau'),patch('hill',[-24,12,6,5]),patch('forest',[-14,22,8,4]),patch('mountain',[-30,-6,4,8])],
  bridges:[[29,-14]],roads:[road(1,0,[[-2,-10]]),road(2,0,[[12,-4]]),road(3,0,[[-12,6]])],forts:[[-4,-4],[4,-4],[6,4]],
  labels:[['Monte Baldo',-10,-25,'land'],['Osteria gorge',18,-12,'land']],note:'The Rivoli plateau sits between Monte Baldo and the gorge of the Adige. The Austrian columns came at it from the heights to the north, up the gorge road from the river and round through the hills behind.'
 },
 // ---- Wellington in the Peninsula, 1809–13
 'peninsula-01-talavera':{
  size:36,towns:[[0,-6,1],[-22,16,1],[22,-6,2],[18,14,2]],front:['areas',[[-1,-6,7,7],[-22,16,10,8],[-10,6,8,6]]],
  rivers:[river('Tagus',[[-38,24],[-24,26],[-10,24],[4,27],[20,25],[38,27]],1.8),river('Portiña',[[8,-28],[10,-16],[8,-4],[10,8],[7,18],[8,25]],1.0)],
  patches:[patch('hill',[0,-6,6,5],'Cerro de Medellín'),patch('hill',[22,-8,6,5],'Cerro de Cascajal'),patch('mountain',[0,-27,24,3],'Sierra de Segurilla'),patch('urban',[-22,16,5,4]),patch('forest',[-12,18,8,4],'Olive groves'),patch('forest',[14,20,6,3])],
  bridges:[[9,-12],[9,6]],roads:[road(2,0,[[9,-6]]),road(3,0,[[9,6]]),road(0,1,[[-10,6]])],forts:[[-3,-2],[3,-2],[-16,12]],
  labels:[['Sierra de Segurilla',-8,-24,'land'],['Olive groves',-12,22,'land']],note:'The allied line ran north from Talavera on the Tagus, through olive groves, to the Cerro de Medellín. The Portiña brook ran in front of it, with the French on the Cerro de Cascajal beyond.'
 },
 'peninsula-02-rodrigo':{
  size:34,towns:[[-14,-20,1],[2,-8,2],[-6,6,2],[10,6,2]],front:['y',-14,-1],
  rivers:[river('Agueda',[[-36,16],[-22,19],[-8,16],[6,19],[20,16],[36,18]],1.4)],
  patches:[patch('hill',[2,-9,8,3],'Greater Teson'),patch('urban',[2,8,9,5]),patch('swamp',[24,10,5,3]),patch('forest',[-26,4,6,5]),patch('hill',[24,-14,6,5])],
  bridges:[[0,17]],roads:[road(0,1,[[-6,-16]]),road(1,2,[[-2,-2]]),road(1,3,[[8,-2]]),road(2,3,[[2,6]])],forts:[[-2,1],[6,2],[2,-4],[14,4]],
  labels:[['Greater Teson',2,-13,'land'],['Ciudad Rodrigo',2,13,'land']],note:'Ciudad Rodrigo stands above the Agueda. The Greater Teson ridge to the north, crowned by the Renaud redoubt, overlooks the walls; the siege batteries there battered the two breaches.'
 },
 'peninsula-03-salamanca':{
  size:36,towns:[[-4,-10,1],[2,8,2],[-24,4,2],[24,12,2]],front:['y',-2,-1],
  rivers:[river('Tormes',[[-36,-26],[-20,-22],[-6,-25],[8,-21],[22,-24],[36,-20]],1.6)],
  patches:[patch('hill',[-4,-10,4,3],'Lesser Arapile'),patch('hill',[2,8,5,4],'Greater Arapile'),patch('hill',[-22,6,10,3]),patch('forest',[26,0,6,6]),patch('forest',[-10,20,8,4])],
  bridges:[[-20,-22]],roads:[road(0,1,[[0,-2]]),road(1,3,[[14,12]]),road(0,2,[[-16,-6]]),road(2,1,[[-12,8]])],forts:[[0,4],[-20,2]],
  labels:[['Southern ridge',-20,11,'land'],['Salamanca',-20,-27,'land']],note:'Two flat-topped hills, the Arapiles, rise from rolling country south of Salamanca. The French held the Greater Arapile and marched west along the ridge beyond it to turn the allied flank.'
 },
 'peninsula-04-vitoria':{
  size:38,towns:[[-28,-20,1],[-6,10,2],[16,4,2],[26,18,2],[24,-24,1]],front:['areas',[[-28,-18,12,10],[24,-24,10,6]]],
  rivers:[river('Zadorra',[[-38,-6],[-26,-2],[-16,-8],[-6,-2],[4,-8],[14,-4],[24,-12],[38,-10]],1.2)],
  patches:[patch('hill',[-6,12,7,4],'Arínez heights'),patch('hill',[-30,10,8,5],'Puebla heights'),patch('urban',[26,18,6,4]),patch('forest',[8,22,8,4]),patch('hill',[-8,-24,10,4])],
  bridges:[[-26,-2],[-10,-5],[4,-8],[20,-9]],roads:[road(0,1,[[-10,-5],[-8,4]]),road(1,2,[[4,6]]),road(2,3,[[20,12]]),road(4,2,[[20,-9]])],forts:[[-4,6],[12,2],[22,14]],
  labels:[['Puebla heights',-30,4,'land'],['Vitoria',26,24,'land'],['Gamarra bridge',22,-14,'water']],note:'The Zadorra winds across the basin of Vitoria with a bridge at almost every village. Joseph’s army faced west across it, with the town and the great road to France behind it.'
 },
 // ---- Operation Compass, 1940–41
 'compass-01-sidi-barrani':{
  size:40,towns:[[26,20,1],[14,8,2],[0,-4,2],[-18,-14,2]],front:['areas',[[26,20,14,10]]],ground:'desert',
  sea:{axis:'y',side:-1,points:[[-44,-24],[-28,-22],[-12,-25],[4,-23],[20,-26],[44,-24]]},
  patches:[patch('hill',[-6,28,34,4],'Escarpment'),patch('hill',[30,0,8,5]),patch('urban',[-18,-14,4,3])],
  roads:[road(0,1,[[20,14]]),road(1,2,[[8,2]]),road(2,3,[[-10,-8]])],forts:[[12,5],[16,11],[-1,-8],[4,0],[-16,-10]],
  labels:[['Mediterranean',-30,-30,'water'],['Escarpment',-6,30,'land'],['Enba gap',28,6,'land']],note:'The Italian Tenth Army held a chain of fortified camps on the coastal plain below the escarpment, with a wide gap between Nibeiwa and the camps to the south.'
 },
 'compass-02-bardia':{
  size:38,towns:[[-26,2,1],[-6,-2,2],[16,-8,2],[4,16,2]],front:['x',-16,-1],ground:'desert',
  sea:{axis:'x',side:1,points:[[-32,28],[-18,26],[-4,29],[10,27],[24,30],[32,28]]},
  patches:[patch('hill',[10,4,10,2],'Wadi'),patch('urban',[16,-8,4,4]),patch('hill',[-30,-20,6,6]),patch('hill',[20,18,6,4])],
  roads:[road(0,1,[[-16,0]]),road(1,2,[[4,-6]]),road(1,3,[[-2,8]]),road(3,2,[[12,4]])],forts:[[-10,-14],[-12,-4],[-10,6],[-6,14],[2,22]],
  labels:[['Perimeter wire and anti-tank ditch',-14,-18,'land'],['Mediterranean',32,-20,'water']],note:'Bardia was ringed by a long perimeter of wire, an anti-tank ditch and concrete posts on the plateau, with the small harbour town in a wadi by the sea.'
 },
 'compass-03-tobruk':{
  size:38,towns:[[-4,24,1],[-6,6,2],[-22,-8,2],[14,-6,2]],front:['y',16,1],ground:'desert',
  sea:{axis:'y',side:-1,points:[[-42,-18],[-26,-20],[-12,-17],[2,-19],[16,-16],[30,-20],[42,-18]]},lakes:[[8,-14,8,2.5,'Tobruk harbour']],
  patches:[patch('urban',[14,-6,5,3]),patch('hill',[-14,-4,10,3],'Pilastrino ridge'),patch('hill',[20,10,8,3]),patch('hill',[-24,16,8,3])],
  roads:[road(0,1,[[-4,14]]),road(1,2,[[-14,0]]),road(1,3,[[4,0]]),road(2,3,[[-4,-10]])],forts:[[-20,12],[-10,12],[0,12],[10,12],[20,10],[-22,-3]],
  labels:[['Tobruk harbour',8,-19,'water'],['El Adem road',-2,29,'land']],note:'Tobruk’s harbour is a long inlet with the town on its southern shore. The fortress perimeter ran in a wide arc of posts and ditch across the desert to the south.'
 },
 'compass-04-beda-fomm':{
  size:38,towns:[[-16,12,1],[-18,-10,2],[-20,-26,2],[6,-2,1]],front:['areas',[[-16,12,10,8],[6,-2,8,6],[-4,6,6,4]]],ground:'desert',
  sea:{axis:'x',side:-1,points:[[-32,-30],[-16,-28],[0,-30],[16,-27],[32,-29]]},
  patches:[patch('hill',[6,-2,3,2],'The Pimple'),patch('swamp',[-24,0,3,10],'Salt marsh'),patch('hill',[24,10,8,8])],
  roads:[road(1,0,[[-17,0]]),road(2,1,[[-19,-18]]),road(3,0,[[-4,6]]),road(1,3,[[-4,-8]])],forts:[[-18,8],[-12,8]],
  labels:[['Via Balbia',-20,-4,'land'],['The Pimple',6,-7,'land'],['Gulf of Sirte',-34,16,'water']],note:'South of Benghazi the coast road runs between the sea and the open desert. Combe Force blocked it at Sidi Saleh, south of Beda Fomm, while the tanks of 4th Armoured Brigade held the low rise called the Pimple on the flank of the Italian column.'
 },
 // ---- The Central Pacific, 1943–45
 'pacific-01-tarawa':{
  size:40,towns:[[-28,-2,1],[-10,-2,2],[4,4,2],[20,0,2]],front:['beachhead',0,0],ground:'desert',
  sea:{axis:'y',side:-1,points:[[-44,-10],[-30,-11],[-14,-9],[0,-10],[16,-8],[30,-7],[44,-5]]},lakes:[[0,34,64,24,'Pacific Ocean'],[46,0,10,12]],
  patches:[patch('forest',[-18,4,6,3],'Palm groves'),patch('forest',[26,4,5,3]),patch('grass',[4,4,14,2])],
  roads:[road(0,1,[[-20,0]]),road(1,2,[[-2,2]]),road(2,3,[[12,2]])],forts:[[-16,-4],[-4,-4],[10,-2],[16,5],[25,-2]],
  landing:[[-30,-16],[-18,-16],[-6,-15],[6,-14]],fleet:[[-30,-26],[-12,-28],[6,-26],[24,-24]],
  labels:[['Tarawa lagoon',-10,-24,'water'],['Betio',0,9,'land'],['Long pier',-10,-13,'water']],note:'Betio is a narrow, flat coral island at the south-west corner of Tarawa atoll. The marines came in from the lagoon on the north shore, where a coral reef lay offshore and a long pier ran out across it.'
 },
 'pacific-02-saipan':{
  size:36,towns:[[-12,4,1],[-16,-20,2],[12,-10,2]],front:['areas',[[-12,6,12,10],[-14,20,10,6]]],
  sea:{axis:'x',side:-1,points:[[-30,-28],[-14,-27],[0,-25],[14,-27],[30,-26]]},
  patches:[patch('mountain',[26,0,7,24]),patch('hill',[12,-10,8,8],'Paradise Valley'),patch('forest',[-6,14,6,4]),patch('swamp',[-20,-6,3,3]),patch('forest',[0,-20,6,4])],
  roads:[road(1,0,[[-18,-8]]),road(2,0,[[0,-6]])],forts:[[-14,0],[-8,0]],
  labels:[['Tanapag plain',-16,-4,'land'],['Philippine Sea',-32,0,'water']],note:'The Tanapag plain is a narrow strip of flat ground between the sea and the hills of northern Saipan. The coast road ran up it to Makunsha.'
 },
 'pacific-03-iwo-jima':{
  size:40,towns:[[-6,12,1],[-30,10,2],[-4,-4,2],[14,-18,2]],front:['beachhead',0,0],ground:'desert',
  sea:{axis:'y',side:1,points:[[-44,12],[-30,16],[-14,19],[2,18],[18,13],[30,6],[44,2]]},lakes:[[-52,10,16,14],[-44,-28,46,30]],
  patches:[patch('hill',[-31,10,6,5],'Mount Suribachi'),patch('mountain',[-35,13,3,3]),patch('hill',[20,-22,12,6],'Motoyama plateau'),patch('hill',[-18,4,5,3]),patch('forest',[30,-10,5,5])],
  roads:[road(0,1,[[-18,10]]),road(0,2,[[-6,2]]),road(2,3,[[4,-12]])],forts:[[-26,5],[-14,-4],[-2,-12],[10,-14],[18,-21]],
  landing:[[-24,22],[-12,24],[2,23],[14,18]],fleet:[[-28,30],[-10,30],[8,28],[24,24]],
  labels:[['Mount Suribachi',-32,6,'land'],['Motoyama plateau',22,-28,'land'],['Pacific Ocean',10,28,'water']],note:'Iwo Jima is a small volcanic island. Mount Suribachi rises at its narrow south-western tip; the landing beaches of soft black volcanic sand run north-east from it toward the airfields on the plateau.'
 },
 'pacific-04-okinawa':{
  size:38,towns:[[2,-22,1],[6,-6,2],[-16,8,2],[10,12,2]],front:['y',-14,-1],
  sea:{axis:'x',side:-1,points:[[-32,-28],[-18,-27],[-4,-25],[10,-28],[24,-26],[32,-27]]},
  rivers:[river('Asa River',[[-30,-2],[-20,-4],[-10,-2],[0,-4]],1.0)],
  patches:[patch('hill',[6,-6,7,3],'Kakazu Ridge'),patch('hill',[-16,8,4,3],'Sugar Loaf Hill'),patch('hill',[10,12,10,6],'Shuri heights'),patch('urban',[-22,18,5,4]),patch('forest',[26,0,6,8]),patch('hill',[24,-18,6,5])],
  bridges:[[-14,-3]],roads:[road(0,1,[[4,-14]]),road(1,3,[[8,4]]),road(0,2,[[-8,-14],[-14,-3]]),road(2,3,[[-4,10]])],forts:[[4,-3],[8,-8],[-14,6],[8,10],[14,14]],
  labels:[['Naha',-22,24,'land'],['East China Sea',-32,0,'water']],note:'South of the landing beaches, the Japanese 32nd Army held line after line of ridges around Shuri Castle, from Kakazu Ridge in the north to Sugar Loaf Hill above Naha in the west.'
 }
};

function catmull(points){const out=[];for(let i=0;i<points.length-1;i++){const p0=points[Math.max(0,i-1)],p1=points[i],p2=points[i+1],p3=points[Math.min(points.length-1,i+2)];for(let s=0;s<16;s++){const t=s/16,t2=t*t,t3=t2*t;out.push([0,1].map(k=>.5*((2*p1[k])+(-p0[k]+p2[k])*t+(2*p0[k]-5*p1[k]+4*p2[k]-p3[k])*t2+(-p0[k]+3*p1[k]-3*p2[k]+p3[k])*t3)));}}out.push(points.at(-1));return out;}
function distance(q,r,points){let best=Infinity,index=0;for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i],dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((q-a[0])*dx+(r-a[1])*dy)/(dx*dx+dy*dy||1))),d=Math.hypot(q-a[0]-t*dx,r-a[1]-t*dy);if(d<best){best=d;index=i;}}return{d:best,index};}
function interpolate(points,value){const p=points.slice().sort((a,b)=>a[0]-b[0]);if(value<=p[0][0])return p[0][1];for(let i=1;i<p.length;i++)if(value<=p[i][0]){const t=(value-p[i-1][0])/(p[i][0]-p[i-1][0]);return p[i-1][1]*(1-t)+p[i][1]*t;}return p.at(-1)[1];}
function own(plan,q,r){const [axis,line,dir]=plan.front;if(axis==='perimeter'){const c=plan.towns[0];return Math.hypot((q-c[0])/1.05,r-c[1])<7?1:2;}if(axis==='beachhead'){const c=plan.towns[0];return Math.hypot(q-c[0],r-c[1])<8?1:2;}if(axis==='evacuation')return r>17||q>=-30&&q<=5&&r>=-17&&r<=6?1:2;if(axis==='areas')return line.some(([cq,cr,rq,rr])=>((q-cq)/rq)**2+((r-cr)/rr)**2<=1)?1:2;return((axis==='x'?q:r)-line)*dir>0?1:2;}
function applyPlan(b,plan){
 // (plan.ground 'desert': open sand and scrub, as in the North African and volcanic-island battles)
 b.mapShape='rectangle';b.each(h=>{h.type=plan.ground==='desert'&&terrainNoise(h.q,h.r,11)<.5?'sand':'grass';h.owner=own(plan,h.q,h.r);});
 for(const area of plan.patches||[]){const [q,r,rx,ry]=area.ellipse;b.each(h=>{const edge=1+.12*Math.sin(h.q*.28+h.r*.19)+.06*Math.sin(h.q*.51-h.r*.27);if(((h.q-q)/rx)**2+((h.r-r)/ry)**2<edge){const street=area.type==='urban'&&((h.q+80)%6===0||(h.r+80)%7===0);h.type=street?'grass':area.type;if(area.type==='urban')h._builtUpArea=true;}});}
 const waterways=(plan.rivers||[]).map(v=>({...v,samples:catmull(v.points)}));
 b.each(h=>{
  if(plan.sea){const s=plan.sea,v=s.axis==='y'?h.q:h.r,c=s.axis==='y'?h.r:h.q;if((c-interpolate(s.points,v))*s.side>0)h.type='water';}
  for(const v of waterways){const near=distance(h.q,h.r,v.samples),width=v.width*(1+.1*Math.sin(near.index*.13));if(near.d<=width)h.type='water';}
  for(const [q,r,rx,ry]of plan.lakes||[])if(((h.q-q)/rx)**2+((h.r-r)/ry)**2<=1)h.type='water';
 });
 // Mark only a narrow connected beach, following the authored shoreline.
 if(plan.sea){const sand=[],s=plan.sea;for(const h of b.hexes.values()){const v=s.axis==='y'?h.q:h.r,c=s.axis==='y'?h.r:h.q;if(h.type!=='water'&&Math.abs(c-interpolate(s.points,v))<2.3&&[[1,0],[-1,0],[0,1],[0,-1]].some(([q,r])=>b.at(h.q+q,h.r+r)?.type==='water'))sand.push(h);}for(const h of sand)if(h.type==='grass')h.type='sand';}
 for(const [q,r]of plan.bridges||[]){
  let best=null;for(const v of waterways){const near=distance(q,r,v.samples);if(!best||near.d<best.d)best={...near,v};}
  if(!best)continue;const i=best.index,a=best.v.samples[Math.max(0,i-2)],z=best.v.samples[Math.min(best.v.samples.length-1,i+2)],angle=Math.atan2(z[1]-a[1],z[0]-a[0])+Math.PI/2;
  b.bridge(q,r,angle,0);const br=b.bridges.at(-1);br.w=SP*(best.v.width*2+2.4);br.h=SP*1.3;
  b.each(h=>{const dx=h.q-q,dy=h.r-r,u=dx*Math.cos(angle)+dy*Math.sin(angle),v=-dx*Math.sin(angle)+dy*Math.cos(angle);if(Math.abs(u)<=br.w/SP/2&&Math.abs(v)<=.66){h.type='bridge';h.owner=own(plan,h.q,h.r);}});
 }
 b.each(h=>{if(h.type==='water')h.owner=0;});return waterways;
}
function buildBattlefield({MapBuilder,stage,seed}){
 const plan=PLANS[stage.id];if(!plan)throw Error('Missing authored battlefield '+stage.id);
 const b=new MapBuilder(plan.size,seed);applyPlan(b,plan);
 const towns=plan.towns.map(([q,r,owner],i)=>{
  const center=b.at(q,r);if(!center||['water','mountain'].includes(center.type))throw Error(stage.id+': town on invalid terrain '+q+','+r);
  // Connected city blocks have streets and park holes, never identical round stamps.
  const c={id:'city_'+(++b.citySeq),name:stage.towns[i],q,r,x:q*SP,y:r*SP,owner,hasFactory:false,hasHarbor:false,hasFarm:false,hp:1000,maxHp:1000,urbanStyle:i%4,incomeBonus:0,manpowerBonus:0};b.cities.push(c);
  const offsets=[[0,0],[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1],[2,0],[-2,0],[0,2],[0,-2]];
  for(const [dq,dr]of offsets){const h=b.at(q+dq,r+dr);if(h&&h.type!=='water'&&h.type!=='bridge'){h.type='urban';h.cityId=c.id;h.owner=owner;h.urbanVariant=(Math.abs(h.q)+Math.abs(h.r))%5;}}
  // Initial friendly source positions all have a safe dry corridor into their town.
  b.each(h=>{if(h.type!=='water'&&h.type!=='bridge'&&Math.hypot(h.q-q,h.r-r)<5)h.owner=owner;});return c;
 });
 // Give every drawn urban block to its nearest named district on the same bank: its owner, not its streets. A town is
 // taken by holding every street it owns, so only the 13-block core above counts (a whole Berlin district tagged to its
 // town meant sweeping 500+ blocks before it fell); the rest of the built-up area is street-fighting cover.
 for(const h of b.hexes.values())if(h.type!=='water'&&(h._builtUpArea||h.type==='urban')&&!h.cityId){const c=towns.slice().sort((a,c)=>(a.q-h.q)**2+(a.r-h.r)**2-((c.q-h.q)**2+(c.r-h.r)**2))[0];if(h.type==='urban')h.urbanVariant=(Math.abs(h.q)+Math.abs(h.r*3))%5;h.owner=c.owner;}
 // Avoid placing battlefield defenders in water, on towns or in a solid fort wall.
 for(const [q,r]of plan.forts||[]){const h=b.at(q,r);if(h&&!['water','bridge','mountain'].includes(h.type))b.fort(q,r,2);}
 const routes=(plan.roads||[]).map(v=>({from:towns[v.from],to:towns[v.to],points:[[towns[v.from].q,towns[v.from].r],...v.via,[towns[v.to].q,towns[v.to].r]].map(([q,r])=>({x:q*SP,y:r*SP}))}));
 const labels=[...(plan.labels||[])];for(const v of plan.rivers||[]){const p=v.points[Math.floor(v.points.length/2)];labels.push([v.name,p[0],p[1],'water']);}
 const names=new Set(),metadata={version:1,northUp:true,note:plan.note,features:labels.filter(([name])=>{if(names.has(name))return false;names.add(name);return true;}).map(([name,q,r,kind])=>({name,x:q*SP,y:r*SP,kind})),routes:routes.map(v=>v.points)};
 return{b,towns,plan,routes,metadata};
}
module.exports={PLANS,buildBattlefield,catmull,distance,applyPlan};
