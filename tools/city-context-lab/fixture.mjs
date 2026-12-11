// Explicit synthetic district for the city-context lab. Never derived from a case, area or Core results.
// Heights are illustrative values copied from an external teaching sandbox; age_band is synthetic metadata,
// not an eligibility check. This page computes no floor area, finance or legal threshold.
export const fixture = {
  schema_version: "city-context-lab-0.1",
  case_id: null,
  scenario_id: null,
  input_hash: null,
  core_version: null,
  geometry_source: "synthetic",
  geometry_source_version: "district-1",
  unit: "m",
  coordinate_system: "LOCAL_DEMO_XZ_Y_UP",
  generated_at: "2026-11-21T00:00:00Z",
  site: {"id":"demo-block","label":"示範街廓（合成）","rect":[-32,-20,32,20]},
  blocks: [
    {"id":"blk-0","rect":[-204,-110,-136,-40],"zone":"com"},
    {"id":"blk-1","rect":[-124,-110,-44,-40],"zone":"com"},
    {"id":"blk-2","rect":[-32,-110,32,-40],"zone":"res"},
    {"id":"blk-3","rect":[40,-110,120,-40],"zone":"com"},
    {"id":"blk-4","rect":[132,-110,212,-40],"zone":"com"},
    {"id":"blk-5","rect":[-204,-20,-136,20],"zone":"res"},
    {"id":"blk-6","rect":[-124,-20,-44,20],"zone":"park"},
    {"id":"blk-7","rect":[40,-20,120,20],"zone":"res"},
    {"id":"blk-8","rect":[132,-20,212,20],"zone":"com"},
    {"id":"blk-9","rect":[-204,30,-136,100],"zone":"res"},
    {"id":"blk-10","rect":[-124,30,-44,100],"zone":"res"},
    {"id":"blk-11","rect":[-32,30,120,100],"zone":"school"},
    {"id":"blk-12","rect":[132,30,212,100],"zone":"res"},
  ],
  roads: [
    {"id":"road-main","label":"20 m 計畫道路","rect":[-320,-40,330,-20],"tier":"emergency"},
    {"id":"road-north","label":"15 m 計畫道路","rect":[-320,-125,330,-110],"tier":"rescue"},
    {"id":"road-south","label":"10 m 計畫道路","rect":[-320,20,330,30],"tier":"aux"},
    {"id":"road-south2","label":"12 m 計畫道路","rect":[-320,100,330,112],"tier":"aux"},
    {"id":"road-west","label":"12 m 計畫道路","rect":[-44,-125,-32,112],"tier":"aux"},
    {"id":"road-east","label":"8 m 巷道","rect":[32,-20,40,30],"tier":"lane"},
    {"id":"road-eastN","label":"8 m 巷道","rect":[32,-110,40,-40],"tier":"lane"},
    {"id":"road-x0","label":"12 m 計畫道路","rect":[-136,-125,-124,112],"tier":"aux"},
    {"id":"road-x3","label":"12 m 計畫道路","rect":[120,-125,132,112],"tier":"aux"},
    {"id":"road-x4","label":"12 m 計畫道路","rect":[212,-125,224,112],"tier":"aux"},
  ],
  context: [
    {"id":"N1","label":"北側住宅大樓","rect":[-30,-66,-6,-44],"height":45,"use":"住宅","age_band":"15-30"},
    {"id":"N2","label":"北側住宅","rect":[0,-64,30,-44],"height":36,"use":"住宅","age_band":"30-45"},
    {"id":"N3","label":"北側公寓","rect":[-30,-106,-4,-88],"height":12,"use":"住宅","age_band":"45plus"},
    {"id":"N4","label":"北側公寓","rect":[2,-106,30,-90],"height":15,"use":"住宅","age_band":"45plus"},
    {"id":"E1","label":"東側公寓","rect":[42,-18,64,-6],"height":15,"use":"住宅","age_band":"45plus"},
    {"id":"E2","label":"東側公寓","rect":[42,4,60,18],"height":12,"use":"住宅","age_band":"30-45"},
    {"id":"E3","label":"東側平房","rect":[70,-18,92,-8],"height":6,"use":"住宅","age_band":"45plus"},
    {"id":"E4","label":"東側住宅大樓","rect":[96,-16,118,16],"height":42,"use":"住宅","age_band":"15-30"},
    {"id":"E5","label":"東側華廈","rect":[68,2,90,18],"height":21,"use":"住商","age_band":"30-45"},
    {"id":"NE1","label":"東北側住商（騎樓）","rect":[42,-56,78,-42],"height":21,"use":"住商","age_band":"30-45"},
    {"id":"NW1","label":"西北側都更大樓","rect":[-112,-96,-82,-68],"height":78,"use":"住宅","age_band":"lt15"},
    {"id":"NW2","label":"西北側住商（騎樓）","rect":[-120,-56,-86,-42],"height":15,"use":"住商","age_band":"30-45"},
    {"id":"MK","label":"傳統市場","rect":[140,34,176,60],"height":6,"use":"市場","age_band":"45plus"},
    {"id":"S1","label":"國小教室（北棟）","rect":[-28,34,56,46],"height":12,"use":"學校","age_band":"30-45"},
    {"id":"S2","label":"國小教室（東棟）","rect":[98,34,116,92],"height":12,"use":"學校","age_band":"30-45"},
    {"id":"S3","label":"國小活動中心","rect":[62,34,92,52],"height":9,"use":"學校","age_band":"15-30"},
    {"id":"G0-0","label":"住宅大樓","rect":[-204,-58,-179.4,-40],"height":46.5,"use":"住商","age_band":"15-30"},
    {"id":"G0-1","label":"新建大樓","rect":[-179.4,-58,-152.8,-40],"height":54.4,"use":"住商","age_band":"lt15"},
    {"id":"G0-2","label":"透天街屋","rect":[-152.8,-55,-146.5,-40],"height":9.6,"use":"店鋪住宅","age_band":"45plus"},
    {"id":"G0-3","label":"住宅大樓","rect":[-146.5,-56.5,-136,-40],"height":37.2,"use":"住商","age_band":"15-30"},
    {"id":"G1-0","label":"公寓","rect":[-204,-110,-182.4,-97.8],"height":15,"use":"住宅","age_band":"45plus"},
    {"id":"G1-1","label":"公寓","rect":[-182.4,-110,-158.7,-97],"height":12,"use":"住宅","age_band":"45plus"},
    {"id":"G1-2","label":"公寓","rect":[-158.7,-110,-141.6,-96],"height":15,"use":"住宅","age_band":"30-45"},
    {"id":"G1-3","label":"透天街屋","rect":[-141.6,-110,-136,-96],"height":9.6,"use":"住宅","age_band":"45plus"},
    {"id":"G2-0","label":"華廈","rect":[-82,-53.5,-65.3,-40],"height":24.8,"use":"住商","age_band":"30-45"},
    {"id":"G2-1","label":"透天街屋","rect":[-65.3,-54.2,-58.2,-40],"height":12.8,"use":"店鋪住宅","age_band":"45plus"},
    {"id":"G2-2","label":"華廈","rect":[-58.2,-54.3,-46,-40],"height":21.7,"use":"住商","age_band":"30-45"},
    {"id":"G3-0","label":"新建大樓","rect":[-80,-110,-57.9,-96],"height":67.2,"use":"住宅","age_band":"lt15"},
    {"id":"G3-1","label":"公寓","rect":[-57.9,-110,-46,-97.9],"height":12,"use":"住宅","age_band":"30-45"},
    {"id":"G4-0","label":"透天街屋","rect":[-124,-110,-114,-103.7],"height":9.6,"use":"住宅","age_band":"30-45"},
    {"id":"G4-1","label":"新建大樓","rect":[-124,-103.7,-114,-81.6],"height":64,"use":"住宅","age_band":"lt15"},
    {"id":"G4-2","label":"住宅大樓","rect":[-124,-81.6,-114,-60],"height":43.4,"use":"住宅","age_band":"15-30"},
    {"id":"G5-0","label":"華廈","rect":[80,-54.5,101.8,-40],"height":18.6,"use":"住商","age_band":"30-45"},
    {"id":"G5-1","label":"透天街屋","rect":[101.8,-53,108,-40],"height":9.6,"use":"店鋪住宅","age_band":"45plus"},
    {"id":"G5-2","label":"透天街屋","rect":[108,-55,118,-40],"height":12.8,"use":"店鋪住宅","age_band":"30-45"},
    {"id":"G6-0","label":"公寓","rect":[42,-110,63.7,-97.9],"height":15,"use":"住宅","age_band":"30-45"},
    {"id":"G6-1","label":"華廈","rect":[63.7,-110,80.1,-96],"height":21.7,"use":"住宅","age_band":"30-45"},
    {"id":"G6-2","label":"透天街屋","rect":[80.9,-110,87.2,-95.9],"height":9.6,"use":"住宅","age_band":"45plus"},
    {"id":"G6-3","label":"透天街屋","rect":[87.2,-110,93.2,-97.3],"height":6.4,"use":"住宅","age_band":"30-45"},
    {"id":"G6-4","label":"華廈","rect":[93.2,-110,110,-96],"height":21.7,"use":"住宅","age_band":"30-45"},
    {"id":"G6-5","label":"公寓","rect":[110,-110,118,-96.6],"height":12,"use":"住宅","age_band":"30-45"},
    {"id":"G7-0","label":"透天街屋","rect":[105.3,-90,118,-83.9],"height":6.4,"use":"住宅","age_band":"45plus"},
    {"id":"G7-1","label":"新建大樓","rect":[98.8,-83.9,118,-62],"height":54.4,"use":"住宅","age_band":"lt15"},
    {"id":"G8-0","label":"公寓","rect":[134,-53.2,155.1,-40],"height":15,"use":"住商","age_band":"45plus"},
    {"id":"G8-1","label":"透天街屋","rect":[155.1,-51.3,162.6,-40],"height":6.4,"use":"店鋪住宅","age_band":"45plus"},
    {"id":"G8-2","label":"透天街屋","rect":[162.6,-53.7,169.3,-40],"height":6.4,"use":"店鋪住宅","age_band":"45plus"},
    {"id":"G8-3","label":"新建大樓","rect":[169.3,-56.3,198.1,-40],"height":60.8,"use":"住商","age_band":"lt15"},
    {"id":"G8-4","label":"公寓","rect":[199.4,-53.1,210,-40],"height":12,"use":"住商","age_band":"45plus"},
    {"id":"G9-0","label":"新建大樓","rect":[134,-110,157.3,-94],"height":57.6,"use":"住宅","age_band":"lt15"},
    {"id":"G9-1","label":"公寓","rect":[159.2,-110,181.7,-96.5],"height":12,"use":"住宅","age_band":"45plus"},
    {"id":"G9-2","label":"華廈","rect":[181.7,-110,201.7,-97],"height":18.6,"use":"住宅","age_band":"30-45"},
    {"id":"G9-3","label":"公寓","rect":[201.7,-110,210,-98.4],"height":15,"use":"住宅","age_band":"45plus"},
    {"id":"G10-0","label":"住宅大樓","rect":[-204,-20,-180.6,-6],"height":46.5,"use":"住宅","age_band":"lt15"},
    {"id":"G10-1","label":"公寓","rect":[-180.6,-20,-164.8,-6.7],"height":15,"use":"住宅","age_band":"30-45"},
    {"id":"G10-2","label":"透天街屋","rect":[-163.6,-20,-156,-8.2],"height":9.6,"use":"住宅","age_band":"30-45"},
    {"id":"G10-3","label":"透天街屋","rect":[-156,-20,-149.2,-8.5],"height":9.6,"use":"住宅","age_band":"45plus"},
    {"id":"G10-4","label":"公寓","rect":[-149.2,-20,-136,-7.6],"height":15,"use":"住宅","age_band":"45plus"},
    {"id":"G11-0","label":"公寓","rect":[-204,8.3,-182.7,20],"height":12,"use":"住宅","age_band":"30-45"},
    {"id":"G11-1","label":"公寓","rect":[-182.7,8.8,-159,20],"height":12,"use":"住宅","age_band":"45plus"},
    {"id":"G11-2","label":"透天街屋","rect":[-159,6,-152.9,20],"height":12.8,"use":"住宅","age_band":"45plus"},
    {"id":"G11-3","label":"公寓","rect":[-151.9,6.3,-136,20],"height":15,"use":"住宅","age_band":"45plus"},
    {"id":"G12-0","label":"公寓","rect":[146,-20,168.9,-8],"height":12,"use":"住商","age_band":"30-45"},
    {"id":"G12-1","label":"透天街屋","rect":[170.2,-20,177.3,-8.1],"height":12.8,"use":"店鋪住宅","age_band":"45plus"},
    {"id":"G12-2","label":"住宅大樓","rect":[177.3,-20,199.2,-6],"height":37.2,"use":"住商","age_band":"30-45"},
    {"id":"G12-3","label":"公寓","rect":[199.2,-20,210,-8.4],"height":12,"use":"住商","age_band":"30-45"},
    {"id":"G13-0","label":"透天街屋","rect":[134,7.7,139.8,20],"height":6.4,"use":"住宅","age_band":"45plus"},
    {"id":"G13-1","label":"透天街屋","rect":[139.8,8.1,147.3,20],"height":9.6,"use":"住宅","age_band":"45plus"},
    {"id":"G13-2","label":"公寓","rect":[148.2,8.8,163.2,20],"height":12,"use":"住宅","age_band":"45plus"},
    {"id":"G13-3","label":"公寓","rect":[163.2,6.3,183.9,20],"height":15,"use":"住宅","age_band":"30-45"},
    {"id":"G13-4","label":"公寓","rect":[185.5,8.3,210,20],"height":15,"use":"住宅","age_band":"45plus"},
    {"id":"G14-0","label":"透天街屋","rect":[-204,30,-197.8,41.7],"height":6.4,"use":"住宅","age_band":"30-45"},
    {"id":"G14-1","label":"公寓","rect":[-197.8,30,-175,43.6],"height":15,"use":"住宅","age_band":"30-45"},
    {"id":"G14-2","label":"透天街屋","rect":[-175,30,-167.4,42.6],"height":12.8,"use":"住宅","age_band":"30-45"},
    {"id":"G14-3","label":"公寓","rect":[-166.4,30,-142.9,43.8],"height":12,"use":"住宅","age_band":"45plus"},
    {"id":"G14-4","label":"公寓","rect":[-142.1,30,-136,43.7],"height":12,"use":"住宅","age_band":"45plus"},
    {"id":"G15-0","label":"公寓","rect":[-204,89,-180.9,100],"height":12,"use":"住宅","age_band":"45plus"},
    {"id":"G15-1","label":"住宅大樓","rect":[-180.9,84,-157.1,100],"height":40.3,"use":"住宅","age_band":"15-30"},
    {"id":"G15-2","label":"透天街屋","rect":[-157.1,85.8,-151.7,100],"height":9.6,"use":"住宅","age_band":"45plus"},
    {"id":"G15-3","label":"透天街屋","rect":[-151.7,87.5,-145.6,100],"height":12.8,"use":"住宅","age_band":"30-45"},
    {"id":"G15-4","label":"透天街屋","rect":[-145.6,86,-136,100],"height":9.6,"use":"住宅","age_band":"30-45"},
    {"id":"G16-0","label":"公寓","rect":[-124,30,-103.3,42.3],"height":12,"use":"住宅","age_band":"45plus"},
    {"id":"G16-1","label":"透天街屋","rect":[-103.3,30,-96.2,41.8],"height":9.6,"use":"住宅","age_band":"45plus"},
    {"id":"G16-2","label":"公寓","rect":[-95.5,30,-75.2,41.3],"height":12,"use":"住宅","age_band":"30-45"},
    {"id":"G16-3","label":"透天街屋","rect":[-75.2,30,-69.8,41.9],"height":12.8,"use":"住宅","age_band":"45plus"},
    {"id":"G16-4","label":"透天街屋","rect":[-69.8,30,-62.1,42.1],"height":9.6,"use":"住宅","age_band":"45plus"},
    {"id":"G16-5","label":"新建大樓","rect":[-62.1,30,-46,46],"height":57.6,"use":"住宅","age_band":"lt15"},
    {"id":"G17-0","label":"透天街屋","rect":[-124,85.9,-117.5,100],"height":9.6,"use":"住宅","age_band":"45plus"},
    {"id":"G17-1","label":"華廈","rect":[-117.5,84.2,-95.6,100],"height":21.7,"use":"住宅","age_band":"30-45"},
    {"id":"G17-2","label":"公寓","rect":[-94.1,87.1,-75.2,100],"height":15,"use":"住宅","age_band":"45plus"},
    {"id":"G17-3","label":"公寓","rect":[-74.3,88.1,-46,100],"height":12,"use":"住宅","age_band":"45plus"},
    {"id":"G18-0","label":"透天街屋","rect":[-124,50,-110.9,55.5],"height":12.8,"use":"住宅","age_band":"30-45"},
    {"id":"G18-1","label":"公寓","rect":[-124,55.5,-113,72.2],"height":12,"use":"住宅","age_band":"45plus"},
    {"id":"G18-2","label":"公寓","rect":[-124,72.2,-112.9,80],"height":12,"use":"住宅","age_band":"45plus"},
    {"id":"G19-0","label":"透天街屋","rect":[197,30,210,35.3],"height":6.4,"use":"住宅","age_band":"45plus"},
    {"id":"G19-1","label":"透天街屋","rect":[198.8,35.3,210,41.6],"height":9.6,"use":"住宅","age_band":"30-45"},
    {"id":"G19-2","label":"公寓","rect":[197.3,41.6,210,60],"height":12,"use":"住宅","age_band":"30-45"},
    {"id":"G20-0","label":"透天街屋","rect":[134,85.3,141.2,100],"height":9.6,"use":"住宅","age_band":"45plus"},
    {"id":"G20-1","label":"華廈","rect":[141.2,86.9,164.8,100],"height":21.7,"use":"住宅","age_band":"30-45"},
    {"id":"G20-2","label":"華廈","rect":[164.8,85.1,184,100],"height":21.7,"use":"住宅","age_band":"30-45"},
    {"id":"G20-3","label":"新建大樓","rect":[184,84,210,100],"height":54.4,"use":"住宅","age_band":"lt15"},
  ],
  routes: {
    walk: [
      {"id":"walk-mrt","label":"捷運出入口","points":[[8,-18],[8,-21.5],[137,-21.5],[137,-19]]},
      {"id":"walk-park","label":"鄰里公園","points":[[-30,-18],[-36,-18],[-36,-2],[-44,-2]]},
      {"id":"walk-school","label":"國小校門","points":[[8,-18],[8,-21.5],[34,-21.5],[34,24],[10,24],[10,30]]},
      {"id":"walk-market","label":"傳統市場","points":[[8,-18],[8,-21.5],[126,-21.5],[126,25],[158,25],[158,30]]},
      {"id":"walk-clinic","label":"診所","points":[[8,-18],[8,-21.5],[36,-21.5],[36,-38.5],[60,-38.5]]},
    ],
    evac: [
      {"id":"evac-0","points":[[-6,-18],[-36,-18],[-36,-4],[-50,-4]]},
      {"id":"evac-1","points":[[20,18],[20,25],[-38,25],[-38,-2],[-50,-2]]},
      {"id":"evac-2","points":[[30,0],[36,0],[36,25],[77,25],[77,32]]},
    ],
    refuge: [
      {"id":"refuge-park","label":"臨時避難：鄰里公園","rect":[-120,-16,-50,16]},
      {"id":"refuge-school","label":"收容處所：國小活動中心","rect":[62,34,92,52]},
    ],
  },
  scenarios: [
    {id:"now",label:"現況",notes:["6 棟 2–5 層老屋，皆無電梯","沿 20 m 道路為斷續騎樓","A、B、C 棟有頂樓加蓋"],open:[],buildings:[
      {"id":"old-A","label":"A 棟公寓","rect":[-30,-20,-2,-8],"height":15},
      {"id":"old-B","label":"B 棟公寓","rect":[2,-20,30,-8],"height":15},
      {"id":"old-C","label":"C 棟公寓","rect":[-30,-3,-6,9],"height":12},
      {"id":"old-D","label":"D 棟公寓","rect":[6,-3,26,9],"height":12},
      {"id":"old-E","label":"E 排透天","rect":[8,11,31,19],"height":6.4},
      {"id":"old-F","label":"F 排街屋","rect":[-30,12,2,19],"height":9.6},
      {"id":"roof-A","label":"A 棟公寓頂樓加蓋","rect":[-27.2,-18.2,-10.4,-9.2],"y0":15,"height":2.6,"kind":"roof"},
      {"id":"roof-B","label":"B 棟公寓頂樓加蓋","rect":[4.8,-18.2,21.6,-9.2],"y0":15,"height":2.6,"kind":"roof"},
      {"id":"roof-C","label":"C 棟公寓頂樓加蓋","rect":[-27.6,-1.2,-13.2,7.8],"y0":12,"height":2.6,"kind":"roof"},
    ]},
    {id:"renovate",label:"老宅延壽",notes:["保留原量體，A–D 棟外掛電梯","不增加樓地板，也不新增停車","經驗上多數工程可不搬遷（實務啟發，非規則）"],open:[],buildings:[
      {"id":"old-A","label":"A 棟公寓","rect":[-30,-20,-2,-8],"height":15},
      {"id":"old-B","label":"B 棟公寓","rect":[2,-20,30,-8],"height":15},
      {"id":"old-C","label":"C 棟公寓","rect":[-30,-3,-6,9],"height":12},
      {"id":"old-D","label":"D 棟公寓","rect":[6,-3,26,9],"height":12},
      {"id":"old-E","label":"E 排透天","rect":[8,11,31,19],"height":6.4},
      {"id":"old-F","label":"F 排街屋","rect":[-30,12,2,19],"height":9.6},
      {"id":"roof-A","label":"A 棟公寓頂樓加蓋","rect":[-27.2,-18.2,-10.4,-9.2],"y0":15,"height":2.6,"kind":"roof"},
      {"id":"roof-B","label":"B 棟公寓頂樓加蓋","rect":[4.8,-18.2,21.6,-9.2],"y0":15,"height":2.6,"kind":"roof"},
      {"id":"roof-C","label":"C 棟公寓頂樓加蓋","rect":[-27.6,-1.2,-13.2,7.8],"y0":12,"height":2.6,"kind":"roof"},
      {"id":"elev-A","label":"A 棟公寓增設電梯","rect":[-17.4,-8,-14.6,-5.4],"height":18.2,"kind":"elevator"},
      {"id":"elev-B","label":"B 棟公寓增設電梯","rect":[14.6,-8,17.4,-5.4],"height":18.2,"kind":"elevator"},
      {"id":"elev-C","label":"C 棟公寓增設電梯","rect":[-19.4,-5.6,-16.6,-3],"height":15.2,"kind":"elevator"},
      {"id":"elev-D","label":"D 棟公寓增設電梯","rect":[14.6,-5.6,17.4,-3],"height":15.2,"kind":"elevator"},
    ]},
    {id:"dangerous",label:"危老（四宗）",notes:["四宗基地各自重建，各自取得所有權人同意","量體分棟，退縮人行道零碎、無整體廣場","每棟各自設車道與地下室"],open:[[-32,-20,0,-16],[0,-20,32,-16],[-32,-5,-28,20],[-32,16,4,20],[4,16,32,20],[30,-5,32,16]],buildings:[
      {"id":"weilao-P1","label":"危老 P1","rect":[-28,-16,-2,-7.5],"height":32,"kind":"new"},
      {"id":"weilao-P2","label":"危老 P2","rect":[2,-16,29,-7.5],"height":32,"kind":"new"},
      {"id":"weilao-P3","label":"危老 P3","rect":[-28,-2,-3,16],"height":28.8,"kind":"new"},
      {"id":"weilao-P4","label":"危老 P4","rect":[6,-2,28,13.8],"height":28.8,"kind":"new"},
    ]},
    {id:"urban",label:"都更（整體）",notes:["整個街廓一次開發：裙樓＋單一塔樓","留設廣場與 4 m 無遮簷人行道","程序（公展、審議）較重、時程較長"],open:[[-28,-16,-14,16],[-28,-20,32,-16],[-32,-20,-28,20],[-28,16,32,20],[30,-16,32,16]],buildings:[
      {"id":"urban-podium","label":"都更裙樓","rect":[-14,-14,28,12],"height":8.7,"kind":"podium"},
      {"id":"urban-tower","label":"都更塔樓","rect":[-6,-12,24,8],"y0":8.7,"height":57.6,"kind":"new"},
      {"id":"urban-roof","label":"屋突","rect":[3,-9,13,-1],"y0":66.3,"height":6,"kind":"podium"},
    ]},
  ],
};

export const SCENARIO_IDS = ["now", "renovate", "dangerous", "urban"];
export const AGE_BANDS = ["lt15", "15-30", "30-45", "45plus"];
// The lab budget is per frame: ≤ 12 draw calls and < 2,000 triangles, compare mode included.
export const BUDGET = {triangles: 2000};
export const LIMITS = {coord: 400, height: 150, context: 150, scenarioBuildings: 40, routePoints: 16};

export function canonical(value) {
  if (typeof value === "number" && !Number.isFinite(value)) throw Error("Non-finite geometry");
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  return JSON.stringify(value);
}

export function geometryPayload(value) {
  return {unit: value.unit, coordinate_system: value.coordinate_system, site: value.site, blocks: value.blocks, roads: value.roads,
    context: value.context, routes: value.routes, scenarios: value.scenarios};
}

export async function geometryHash(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(geometryPayload(value))));
  return "sha256:" + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

// Worst frame: every layer on, compare mode (shared layers once, "now" plus the busiest other scenario).
export function frameTriangles(value) {
  const site = s => s.buildings.length * 12 + s.open.length * 2;
  const [now, ...others] = value.scenarios;
  const shared = value.context.length * 12 + (1 + value.blocks.length + value.roads.length) * 2 + value.routes.refuge.length * 2 +
    [...value.routes.walk, ...value.routes.evac].reduce((n, r) => n + (r.points.length - 1) * 2, 0);
  return shared + site(now) + Math.max(...others.map(site));
}

const finite = n => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= LIMITS.coord;
const isRect = r => Array.isArray(r) && r.length === 4 && r.every(finite) && r[0] < r[2] && r[1] < r[3];
const isBox = b => b && typeof b.id === "string" && isRect(b.rect) && Number.isFinite(b.height) && b.height > 0 && b.height <= LIMITS.height &&
  (b.y0 === undefined || (Number.isFinite(b.y0) && b.y0 >= 0 && b.y0 + b.height <= LIMITS.height));
const isLine = r => r && typeof r.id === "string" && Array.isArray(r.points) && r.points.length >= 2 && r.points.length <= LIMITS.routePoints &&
  r.points.every(p => Array.isArray(p) && p.length === 2 && p.every(finite));
const inside = (r, s, tol) => r[0] >= s[0] - tol && r[1] >= s[1] - tol && r[2] <= s[2] + tol && r[3] <= s[3] + tol;

export function validateDistrict(value) {
  if (value.geometry_source !== "synthetic" || value.case_id !== null || value.input_hash !== null || value.core_version !== null || value.scenario_id !== null) throw Error("Synthetic data only");
  if (value.schema_version !== "city-context-lab-0.1" || value.unit !== "m" || value.coordinate_system !== "LOCAL_DEMO_XZ_Y_UP") throw Error("Unsupported lab contract");
  if (!value.geometry_source_version || !value.generated_at || !value.site?.id || !isRect(value.site.rect)) throw Error("Missing site geometry");
  for (const list of [value.blocks, value.roads]) if (!Array.isArray(list) || !list.length || !list.every(x => x && typeof x.id === "string" && isRect(x.rect))) throw Error("Missing district geometry");
  if (!Array.isArray(value.context) || !value.context.length || value.context.length > LIMITS.context) throw Error("Context count outside limits");
  if (!value.context.every(c => isBox(c) && AGE_BANDS.includes(c.age_band))) throw Error("Missing context geometry");
  const r = value.routes;
  if (!r || ![...r.walk, ...r.evac].every(isLine) || !r.refuge.every(x => typeof x.id === "string" && isRect(x.rect))) throw Error("Missing route geometry");
  if (!Array.isArray(value.scenarios) || value.scenarios.map(s => s.id).join() !== SCENARIO_IDS.join()) throw Error("Scenario set must be now, renovate, dangerous, urban");
  for (const s of value.scenarios) {
    if (!s.label || !Array.isArray(s.notes) || !Array.isArray(s.open) || !s.open.every(isRect)) throw Error("Incomplete scenario " + s.id);
    if (!Array.isArray(s.buildings) || !s.buildings.length || s.buildings.length > LIMITS.scenarioBuildings || !s.buildings.every(isBox)) throw Error("Missing scenario geometry " + s.id);
    if (!s.buildings.every(b => inside(b.rect, value.site.rect, 3))) throw Error("Scenario geometry outside the synthetic block " + s.id);
  }
  const unique = ids => new Set(ids).size === ids.length;
  const district = [value.site.id, ...[...value.blocks, ...value.roads, ...value.context].map(x => x.id)];
  if (!unique(district) || !value.scenarios.every(s => unique(s.buildings.map(b => b.id)) && s.buildings.every(b => !district.includes(b.id)))) throw Error("Duplicate object id");
  if (frameTriangles(value) >= BUDGET.triangles) throw Error("Triangle budget exceeded");
  return value;
}
