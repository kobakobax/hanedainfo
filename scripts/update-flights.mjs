import fs from "node:fs/promises";
import path from "node:path";

const API_KEY = process.env.RAPIDAPI_KEY;
if (!API_KEY) {
  console.error("Missing RAPIDAPI_KEY");
  process.exit(1);
}

const JAPAN_AIRPORTS = new Set([
  // 北海道
  "CTS", "HKD", "AKJ", "OBO", "KUH", "SHB", "MMB", "WKJ", "MBE",
  // 東北
  "AOJ", "MSJ", "ONJ", "AXT", "HNA", "SDJ", "GAJ", "SYO", "FKS",
  // 関東・甲信越・北陸・東海
  "HND", "NRT", "HAC", "KIJ", "TOY", "NTQ", "KMQ", "FSZ", "NGO", "NKM",
  // 近畿
  "ITM", "KIX", "UKB", "SHM",
  // 中国・四国
  "TTJ", "YGJ", "IZO", "IWJ", "OKJ", "HIJ", "IWK", "UBJ",
  "TKS", "TAK", "MYJ", "KCZ",
  // 九州・沖縄
  "FUK", "KKJ", "HSG", "NGS", "OIT", "KMJ", "MIY", "KOJ",
  "ASJ", "OKA", "MMY", "SHI", "ISG", "OGN", "KTD", "MMD", "UEO",
  // 予備（画像記載コードの互換維持）
  "IWD", "CBI", "OKI", "TOT", "TSJ", "IKI", "FUJ", "AXJ"
]);
function formatJstIsoMinute(date) {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}`;
}

function formatJstHHmm(date) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tokyo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(date);
}

function extractHHmm(timeStr) {
  if (!timeStr) return "";
  const match = String(timeStr).match(/(\d{2}:\d{2})/);
  return match ? match[1] : "";
}

function convertStatusToJa(status) {
  const map = {
    Scheduled: "搭乗手続き中",
    CheckIn: "搭乗手続き中",
    Boarding: "搭乗中",
    GateClosed: "搭乗締切",
    Departed: "出発済み",
    EnRoute: "飛行中",
    Arrived: "到着",
    Canceled: "欠航",
    Delayed: "遅延"
  };
  return map[status] || status;
}

function convertDestToJa(enName, iataCode) {
  const codeMap = {
    CTS: "札幌(新千歳)", HKD: "函館", AKJ: "旭川", OBO: "帯広", KUH: "釧路", SHB: "中標津",
    MMB: "女満別", WKJ: "稚内", MBE: "紋別", AOJ: "青森", MSJ: "三沢", ONJ: "大館能代",
    AXT: "秋田", HNA: "花巻", SDJ: "仙台", GAJ: "山形", SYO: "庄内", FKS: "福島",
    HAC: "八丈島", KIJ: "新潟", TOY: "富山", NTQ: "能登", KMQ: "小松", FSZ: "静岡",
    NGO: "名古屋(中部)", NKM: "名古屋(小牧)", ITM: "大阪(伊丹)", KIX: "大阪(関西)", UKB: "神戸", SHM: "南紀白浜",
    TTJ: "鳥取", YGJ: "米子", IZO: "出雲", IWJ: "萩・石見", OKJ: "岡山", HIJ: "広島",
    IWK: "岩国", UBJ: "山口宇部", TAK: "高松", TKS: "徳島", MYJ: "松山", KCZ: "高知",
    FUK: "福岡", KKJ: "北九州", HSG: "佐賀", NGS: "長崎", OIT: "大分", KMJ: "熊本",
    MIY: "宮崎", KOJ: "鹿児島", ASJ: "奄美", OKA: "沖縄(那覇)", MMY: "宮古", SHI: "下地島",
    ISG: "石垣", OGN: "久米島", KTD: "北大東", MMD: "南大東", UEO: "久米島(旧/予備)",
    ICN: "ソウル(仁川)", GMP: "ソウル(金浦)", PUS: "釜山", TPE: "台北(桃園)", TSA: "台北(松山)", HKG: "香港",
    MFM: "マカオ", PVG: "上海(浦東)", SHA: "上海(虹橋)", PEK: "北京(首都)", PKX: "北京(大興)", CAN: "広州",
    SZX: "深圳", TSN: "天津", TAO: "青島", DLC: "大連", SIN: "シンガポール", BKK: "バンコク(スワンナプーム)",
    DMK: "バンコク(ドンムアン)", KUL: "クアラルンプール", MNL: "マニラ", SGN: "ホーチミン", HAN: "ハノイ", CGK: "ジャカルタ",
    DPS: "バリ島(デンパサール)", DEL: "デリー", BOM: "ムンバイ", SYD: "シドニー", MEL: "メルボルン", BNE: "ブリスベン",
    CNS: "ケアンズ", GUM: "グアム", HNL: "ホノルル", LAX: "ロサンゼルス", SFO: "サンフランシスコ", SEA: "シアトル",
    PDX: "ポートランド", JFK: "ニューヨーク(JFK)", EWR: "ニューヨーク(ニューアーク)", IAD: "ワシントンD.C.(ダレス)", ORD: "シカゴ", DFW: "ダラス・フォートワース",
    IAH: "ヒューストン", ATL: "アトランタ", DTW: "デトロイト", MSP: "ミネアポリス", YVR: "バンクーバー", YYZ: "トロント",
    LHR: "ロンドン(ヒースロー)", CDG: "パリ(シャルル・ド・ゴール)", FRA: "フランクフルト", MUC: "ミュンヘン", HEL: "ヘルシンキ", FCO: "ローマ",
    MXP: "ミラノ", VIE: "ウィーン", CPH: "コペンハーゲン", ARN: "ストックホルム", IST: "イスタンブール", DOH: "ドーハ",
    DXB: "ドバイ"
  };
  const cleanIata = (iataCode || "").toUpperCase();
  if (codeMap[cleanIata]) return codeMap[cleanIata];
  return enName || cleanIata;
}

async function main() {
  const now = new Date();
  const fromStr = formatJstIsoMinute(new Date(now.getTime() - 10 * 60 * 1000));
  const toStr = formatJstIsoMinute(new Date(now.getTime() + 150 * 60 * 1000));

  const url =
    `https://aerodatabox.p.rapidapi.com/flights/airports/iata/HND/${fromStr}/${toStr}` +
    `?direction=Departure&withLeg=true&withCancelled=true&withCodeshares=true`;

  const res = await fetch(url, {
    headers: {
      "X-RapidAPI-Key": API_KEY,
      "X-RapidAPI-Host": "aerodatabox.p.rapidapi.com"
    }
  });

  if (!res.ok) {
    throw new Error(`AeroDataBox HTTP ${res.status}: ${await res.text()}`);
  }

  const data = await res.json();
  const departures = data.departures || [];

  const rawFlightList = departures.map(item => {
    const departureInfo = item.departure || item.movement || {};
    const airline = item.airline || {};
    const rawFlightNo = String(item.number || "").toUpperCase().replace(/\s+/g, "").trim();
    const airlineCode = String(airline.iata || airline.icao || "").toUpperCase().trim();
    // 例: "7G45" -> prefix="7G", number="45" / "JL639" -> prefix="JL", number="639"
    const match = rawFlightNo.match(/^([A-Z]\d|\d[A-Z]|[A-Z]{2,3})[-]?(\d+[A-Z]?)$/);
    const flightNo = match
      ? `${match[1]}${match[2]}`
      : (airlineCode && /^\d+[A-Z]?$/.test(rawFlightNo) ? `${airlineCode}${rawFlightNo}` : rawFlightNo);


    const schedRaw = departureInfo.scheduledTime?.local || departureInfo.scheduledTimeLocal || "";
    const revRaw =
      departureInfo.revisedTime?.local ||
      departureInfo.revisedTimeLocal ||
      departureInfo.actualTime?.local ||
      departureInfo.actualTimeLocal ||
      "";

    const scheduledTime = extractHHmm(schedRaw);
    const parsedEstimatedTime = extractHHmm(revRaw);
    const isTimeChanged = parsedEstimatedTime !== "" && parsedEstimatedTime !== scheduledTime;
    const estimatedTime = isTimeChanged ? parsedEstimatedTime : "";

    const destEn = item.arrival?.airport?.municipalityName || item.arrival?.airport?.name || "";
    const destIata = (item.arrival?.airport?.iata || "").toUpperCase();
    const destIcao = (item.arrival?.airport?.icao || "").toUpperCase();
    const countryCode = (item.arrival?.airport?.countryCode || "").toUpperCase();
    const destJa = convertDestToJa(destEn, destIata);

    const isInternational = !(
      countryCode === "JP" ||
      JAPAN_AIRPORTS.has(destIata) ||
      destIcao.startsWith("RJ") ||
      destIcao.startsWith("RO")
    );

    const rawTerm = String(departureInfo.terminal || item.terminal || "");
    let terminal = "";
    if (rawTerm === "1" || rawTerm.includes("T1")) terminal = "T1";
    else if (rawTerm === "2" || rawTerm.includes("T2")) terminal = "T2";
    else if (rawTerm === "3" || rawTerm.includes("T3")) terminal = "T3";
    else if (!isInternational) {
      terminal = ["NH", "ANA", "HD", "ADO", "6J", "SNJ"].includes(airlineCode) || destIata === "IWK"
        ? "T2"
        : "T1";
    } else {
      terminal = "T3";
    }

    const statusRaw = item.status || "Scheduled";
    const gate = departureInfo.gate || item.gate || "";
    const remarksJa = convertStatusToJa(statusRaw);
    const normalStatuses = ["搭乗手続き中", "搭乗中", "搭乗締切", "Scheduled", "CheckIn", "Boarding", "GateClosed", "Expected", ""];
    const isOrangeLamp = (!normalStatuses.includes(statusRaw) && !normalStatuses.includes(remarksJa)) || isTimeChanged;


    return {
      logo: "",
      airlineName: airline.name || "",
      flightNo: String(flightNo),
      isOrangeLamp,
      destinationJa: destJa,
      destinationEn: destEn,
      scheduledTime,
      estimatedTime,
      security: "",
      gate,
      remarksJa,
      remarksEn: statusRaw,
      isInternational,
      terminal
    };
  });

  // コードシェア結合（Code.gsと同等）
  const mergedFlights = [];
  const processed = new Set();

  for (let i = 0; i < rawFlightList.length; i++) {
    if (processed.has(i)) continue;
    const base = rawFlightList[i];
    const group = [base];
    processed.add(i);

    for (let j = i + 1; j < rawFlightList.length; j++) {
      if (processed.has(j)) continue;
      const target = rawFlightList[j];
      const sameTime = base.scheduledTime === target.scheduledTime && base.scheduledTime !== "";
      const sameDest =
        (base.destinationJa === target.destinationJa && base.destinationJa !== "") ||
        (base.destinationEn === target.destinationEn && base.destinationEn !== "");
      const sameTerm = base.terminal === target.terminal;
      const diffAirline = base.airlineName.toLowerCase() !== target.airlineName.toLowerCase();
      const g1 = String(base.gate || "").trim();
      const g2 = String(target.gate || "").trim();
      const gateMatch = !(g1 && g1 !== "-" && g2 && g2 !== "-") || g1 === g2;

      if (sameTime && sameDest && sameTerm && diffAirline && gateMatch) {
        group.push(target);
        processed.add(j);
      }
    }

    let parentIndex = 0;
    if (group.length > 1) {
      if (!base.isInternational) {
        const idx = group.findIndex(f => {
          const digits = String(f.flightNo).match(/\d+/)?.[0] || "";
          return digits.length > 0 && digits.length < 4;
        });
        if (idx !== -1) parentIndex = idx;
      } else {
        let minNum = Infinity;
        group.forEach((f, idx) => {
          const m = String(f.flightNo).match(/\d+/);
          const n = m ? parseInt(m[0], 10) : Infinity;
          if (n < minNum) {
            minNum = n;
            parentIndex = idx;
          }
        });
      }
    }

    const parent = group[parentIndex];
    const children = group.filter((_, idx) => idx !== parentIndex);

    mergedFlights.push({
      ...parent,
      jointAirline: children.map(c => c.airlineName).join(","),
      jointFlightNo: children.map(c => c.flightNo).join(",")
    });
  }

  const lastUpdate = formatJstHHmm(now);
  await fs.mkdir(path.resolve("data"), { recursive: true });

  for (const term of ["T1", "T2", "T3"]) {
    const payload = {
      success: true,
      lastUpdate,
      flights: mergedFlights.filter(f => f.terminal === term)
    };
    await fs.writeFile(
      path.resolve("data", `${term}.json`),
      JSON.stringify(payload, null, 2),
      "utf8"
    );
  }

  console.log(`Updated T1/T2/T3 at ${lastUpdate} JST`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
