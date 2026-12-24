/**
 * 이앙기 부품책마다의 그림 번호: 같은 3D 모형을 모델마다 제 책으로 보게 한다. YR8D(0CNP6-M04321)는 machine3d.ts의 부위표에 있다.
 * 여섯 권을 부품번호로 하나씩 맞춰 만들었다 (모양과 도면 안의 번호는 같고 그림 번호와 새로 바뀐 부품번호만 다르다). 새 책이 나오면 다시 맞춰야 한다.
 * DA와 DAG에는 컨트롤러 도면이 따로 없고 승강·레벨 컨트롤 유니트가 프레임 도면에 있다: 그 도면만 두 묶음에 같이 나온다.
 */
export type PlanterBook = {
  edition: string;
  /** 묶음 → 그림 번호 */
  figs: Record<string, string>;
  /** 자리가 없는 도면: 직진(D) 사양의 안테나 · 스위치, 명판 · 설명서, 부대품 · 키트 */
  others: [string, string, string];
};
/** 떼어 보는 모형(앞차축·식부부·구동축)이 쓰는 것 */
export type PlanterParts = {
  /** 바탕이 되는 책(YR8D, YR6D)의 그림 번호 → 이 책의 그림 번호 */
  figs: Record<string, string>;
  /** 식부부 모형에서 도면으로만 보는 곳 */
  zones: Record<string, string>;
  /** 고밀도 모 사양의 로터 암 */
  dense: string;
};

export const PLANTER_BOOKS: Record<string, PlanterBook> = {
  YR6D: {
    edition: "0CNP6-M04331",
    figs: {
      bonnet: "71 217", panel: "72 216", wheel: "81 82 218", column: "83 219 220 221", levers: "89 222 94 95", pedals: "91 85 86 84 87 88", shift: "90 92 223 93", deck: "73 74", sidestep: "75 76",
      seat: "77 78 79", frame: "67 215", frontframe: "68", jointframe: "21", engine: "1 203", aircleaner: "2", radiator: "4 3", muffler: "5", belt: "20", tank: "6", fuelline: "7", battery: "16",
      relay: "14 205 15 17 18", controller: "19 209", mission: "22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39", hst: "40 210", pump: "41 211 42 212", valve: "44", steer: "43 45 213 80",
      front: "46 47 48 49 50", fwheel: "62 214", rear: "51 52 54 55 56 57 59", sideclutch: "58 60", rwheel: "61", rshaft: "53", ptoshaft: "65 66", liftcyl: "8 9", links: "69 70",
      hitch: "115 116 117 118", rolling: "10 11 12 13 204", pto: "63 64 96 97 98", rotor: "99 103 108 109 197 198", beam: "101 102", center: "100", pshafts: "104", floats: "119 120 121 122 123",
      levelrotor: "110 225 111 112 113 114", pframe: "145 146 147", guards: "148", pickup: "124 125 126 127 149", table: "128", tabletop: "129 137 138", tablefeed: "132 133 134 135 136 142 105",
      press: "131 130 139 140 141", rail: "143 199 144", lateral: "106 107", trays: "153 228 150 226 151", mirror: "152 227", cmarker: "155", smarker: "156", marker: "157 158", markerunit: "154",
      hopper: "176 191 192 167", meter: "180 179 181 182 183 184 185 186 170", blower: "178 177 168 169", airtank: "171", fframe: "172 166 173 187", fhoses: "174 175 190", furrow: "189 188",
    },
    others: ["206 207 208 224", "159 193 194 165 229", "160 161 162 163 164 195 200 201 196 202"],
  },
  YR8DA: {
    edition: "0CNP7-M00500",
    figs: {
      bonnet: "74 75", panel: "76", wheel: "87 88", column: "89 15 90", levers: "96 101 102", pedals: "98 92 93 91 94 95", shift: "97 99 100", deck: "77 78 79", sidestep: "80 81 82",
      seat: "83 84 85", frame: "70", frontframe: "71", jointframe: "24 25", engine: "1", aircleaner: "2", radiator: "3", muffler: "4", belt: "23", tank: "5", fuelline: "6", battery: "17",
      relay: "14 16 18 20", controller: "70", mission: "26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43", hst: "44", pump: "45 46 7", valve: "47", steer: "48 86", front: "49 50 51 52 53",
      fwheel: "65 251", rear: "54 55 57 58 59 60 62", sideclutch: "61 63", rwheel: "64", rshaft: "56", ptoshaft: "68 69", liftcyl: "8 9", links: "72 73", hitch: "128 127 129",
      rolling: "10 11 12 13", pto: "66 67 104 105 106", rotor: "107 111 119 121 118 120", beam: "109 110", center: "108", pshafts: "112", floats: "130 131 132 133",
      levelrotor: "122 123 124 125 126", pframe: "194 195 196", guards: "197", pickup: "134 135 136 137 198",
      table: "150 140 141 151 152 143 154 148 159 138 161 172 163 164 173 174 170 180 185 188 201", tabletop: "182",
      tablefeed: "145 156 142 153 157 147 158 167 177 165 175 146 168 178 169 179 186 113", press: "144 155 149 160 187 166 176 171 181 139 162 184 183", rail: "190 189 192 191 193",
      lateral: "114 115 116 117", trays: "199 200 204 203", mirror: "202", cmarker: "206", smarker: "207", marker: "208 209", markerunit: "205", hopper: "246 247 238 239 219",
      meter: "222 223 224 225 226 227 228 229 243", blower: "220 221 241 242", airtank: "231", fframe: "240 230 232 233", fhoses: "244 245 237", furrow: "236 234 235",
    },
    others: ["19 21 22 103", "210 217 218 248 249", "211 212 213 214 215 216 250"],
  },
  YR8DAG: {
    edition: "0CNP7-M02480",
    figs: {
      bonnet: "75", panel: "76", wheel: "88 89", column: "90 15 91", levers: "97 102 103", pedals: "99 93 94 92 95 96", shift: "98 100 101", deck: "77 78 79", sidestep: "80 81 82",
      seat: "83 84 86 85", frame: "71", frontframe: "72", jointframe: "25 26", engine: "1", aircleaner: "2", radiator: "3", muffler: "4", belt: "24", tank: "5", fuelline: "6", battery: "17",
      relay: "14 16 18 20", controller: "71", mission: "27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44", hst: "45", pump: "46 47 7", valve: "48", steer: "49 87", front: "50 51 52 53 54",
      fwheel: "66", rear: "55 56 58 59 60 61 63", sideclutch: "62 64", rwheel: "65", rshaft: "57", ptoshaft: "69 70", liftcyl: "8 9", links: "73 74", hitch: "130 129 131", rolling: "10 11 12 13",
      pto: "67 68 106 107 108", rotor: "109 113 121 123 120 122", beam: "111 112", center: "110", pshafts: "114", floats: "132 133 134 135", levelrotor: "124 125 126 127 128", pframe: "196 197 198",
      guards: "199", pickup: "136 137 138 139 200", table: "152 142 143 153 154 145 156 150 161 140 163 174 165 166 175 176 172 182 187 190 202", tabletop: "184",
      tablefeed: "147 158 144 155 159 149 160 169 179 167 177 148 170 180 171 181 188 115", press: "146 157 151 162 189 168 178 173 183 141 164 186 185", rail: "192 191 194 193 195",
      lateral: "116 117 118 119", trays: "201 205 204", mirror: "203", cmarker: "207", smarker: "208", marker: "209 210", markerunit: "206", hopper: "246 247 238 239 219",
      meter: "222 223 224 225 226 227 228 229 243", blower: "220 221 241 242", airtank: "231", fframe: "240 230 232 233", fhoses: "244 245 237", furrow: "236 234 235", antenna: "22 23 19",
      autobox: "104 21 105",
    },
    others: ["", "211 218 248 249", "212 213 214 215 216 217 250"],
  },
  YR6DA: {
    edition: "0CNP7-M00490",
    figs: {
      bonnet: "73 74", panel: "75", wheel: "84 85", column: "86 15 87", levers: "93 98 99", pedals: "95 89 90 88 91 92", shift: "94 96 97", deck: "76 77", sidestep: "78 79", seat: "80 81 82",
      frame: "69", frontframe: "70", jointframe: "24", engine: "1", aircleaner: "2", radiator: "4 3", muffler: "5", belt: "23", tank: "6", fuelline: "7", battery: "17", relay: "14 16 18 20",
      controller: "69", mission: "25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42", hst: "43", pump: "44 45", valve: "46", steer: "47 83", front: "48 49 50 51 52", fwheel: "64 211",
      rear: "53 54 56 57 58 59 61", sideclutch: "60 62", rwheel: "63", rshaft: "55", ptoshaft: "67 68", liftcyl: "8 9", links: "71 72", hitch: "125 124 126", rolling: "10 11 12 13",
      pto: "65 66 101 102 103", rotor: "104 108 115 117 116 118", beam: "106 107", center: "105", pshafts: "109", floats: "127 128 129 130 131", levelrotor: "119 120 121 122 123",
      pframe: "154 155 156", guards: "157", pickup: "132 133 134 135 158", table: "136 137 138", tabletop: "146", tablefeed: "140 141 142 143 144 150 110", press: "139 145 147 148 149",
      rail: "151 152 153", lateral: "111 112 113 114", trays: "165 164 159 160 161", mirror: "162 163", cmarker: "167", smarker: "168", marker: "169 170", markerunit: "166",
      hopper: "205 206 198 199 180", meter: "187 186 188 189 190 191 192 193 202", blower: "185 184 200 201", airtank: "181", fframe: "182 210 183 194", fhoses: "203 204 197", furrow: "196 195",
    },
    others: ["19 21 22 100", "171 178 179 208 209", "172 173 174 175 176 177 207"],
  },
  YR6DAG: {
    edition: "0CNP7-M02470",
    figs: {
      bonnet: "74", panel: "75", wheel: "85 86", column: "87 15 88", levers: "94 99 100", pedals: "96 90 91 89 92 93", shift: "95 97 98", deck: "76 77", sidestep: "78 79", seat: "80 81 83 82",
      frame: "70", frontframe: "71", jointframe: "25", engine: "1", aircleaner: "2", radiator: "4 3", muffler: "5", belt: "24", tank: "6", fuelline: "7", battery: "17", relay: "14 16 18 20",
      controller: "70", mission: "26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43", hst: "44", pump: "45 46", valve: "47", steer: "48 84", front: "49 50 51 52 53", fwheel: "65",
      rear: "54 55 57 58 59 60 62", sideclutch: "61 63", rwheel: "64", rshaft: "56", ptoshaft: "68 69", liftcyl: "8 9", links: "72 73", hitch: "127 126 128", rolling: "10 11 12 13",
      pto: "66 67 103 104 105", rotor: "106 110 117 119 118 120", beam: "108 109", center: "107", pshafts: "111", floats: "129 130 131 132 133", levelrotor: "121 122 123 124 125",
      pframe: "156 157 158", guards: "159", pickup: "134 135 136 137 160", table: "138 139 140", tabletop: "148", tablefeed: "142 143 144 145 146 152 112", press: "141 147 149 150 151",
      rail: "153 154 155", lateral: "113 114 115 116", trays: "165 164 161 162", mirror: "163", cmarker: "167", smarker: "168", marker: "169 170", markerunit: "166", hopper: "204 205 197 198 179",
      meter: "186 185 187 188 189 190 191 192 201", blower: "184 183 199 200", airtank: "180", fframe: "181 209 182 193", fhoses: "202 203 196", furrow: "195 194", antenna: "22 23 19",
      autobox: "101 21 102",
    },
    others: ["", "171 178 207 208", "172 173 174 175 176 177 206"],
  },
};

export const PLANTER_PARTS: Record<string, PlanterParts> = {
  YR8DA: {
    figs: { "30": "33", "32": "35", "35": "38", "47": "49", "48": "50", "49": "51", "50": "52", "51": "53", "54": "56", "55": "57", "63": "65", "64": "66", "67": "69", "102": "107", "111": "119", "112": "121" },
    zones: { "w-table": "150 151 152 155 156 157 158 159 160 187 172 173 174 176 177 178 179 180 181", "w-floats": "130 131 132", "w-center": "108", "w-shafts": "112", "w-frame": "109 111" },
    dense: "118·120",
  },
  YR8DAG: {
    figs: { "30": "34", "32": "36", "35": "39", "47": "50", "48": "51", "49": "52", "50": "53", "51": "54", "54": "57", "55": "58", "63": "66", "64": "67", "67": "70", "102": "109", "111": "121", "112": "123" },
    zones: { "w-table": "152 153 154 157 158 159 160 161 162 189 174 175 176 178 179 180 181 182 183", "w-floats": "132 133 134", "w-center": "110", "w-shafts": "114", "w-frame": "111 113" },
    dense: "120·122",
  },
  YR6DA: {
    figs: { "29": "32", "31": "34", "34": "37", "46": "48", "47": "49", "48": "50", "49": "51", "50": "52", "53": "55", "54": "56", "62": "64", "63": "65", "66": "68", "99": "104", "108": "115", "109": "117" },
    zones: { "w-table": "136 137 138 139 140 142 143 144 146 148 149 151 153", "w-floats": "127 128 129", "w-center": "105", "w-shafts": "109", "w-frame": "106 108" },
    dense: "116·118",
  },
  YR6DAG: {
    figs: { "29": "33", "31": "35", "34": "38", "46": "49", "47": "50", "48": "51", "49": "52", "50": "53", "53": "56", "54": "57", "62": "65", "63": "66", "66": "69", "99": "106", "108": "117", "109": "119" },
    zones: { "w-table": "138 139 140 141 142 144 145 146 148 150 151 153 155", "w-floats": "129 130 131", "w-center": "107", "w-shafts": "111", "w-frame": "108 110" },
    dense: "118·120",
  },
};
