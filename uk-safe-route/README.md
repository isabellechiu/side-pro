# 🚶 英國安全路線比較 + 出門安全模擬器(原型 v0.2)

輸入起點與終點(地名或經緯度),取得 2–3 條步行路線,疊上 **data.police.uk** 的真實街頭犯罪紀錄,
依類別加權算出每條路線的風險、標出熱點路段,並提供:

- 🔮 **治安預報**(良好/普通/留意/危險,規則式估計,不是預測保證)
- 🧰 **自保工具建議**(只列英國合法可攜帶的物品)與行為建議
- 📍 **沿途區段犯罪概況**(常見犯罪類別、月趨勢、各類別的注意事項)
- 🎮 **出門安全模擬器**(`simulator.html`):選路線、時段、速度,按播放看小人沿路走、風險條跳動、進入熱點跳警告,並模擬「簽到/延誤/偏離 → 通知家人」。
- 😷 **擁擠／通風・口罩建議**(v0.2):依路段的密閉程度與時段人流,給三段建議「不用戴／可戴可不戴／建議戴」。戶外步行通常不必戴;尖峰地鐵、擁擠公車、密閉車站大廳才值得短暫戴上。治安評分與犯罪圖層**完全不變**。

> 犯罪數字來自 data.police.uk;口罩層的倫敦人流來自 TfL 公開典型曲線、感染因子來自 UKHSA 公開監測(都有快照日期)。API 失敗會改用**標示清楚的啟發式**,不會假裝是實測。口罩建議是一般參考,不是醫療診斷,也不是 NHS 或英國政府的規定。

## 檔案
| 檔案 | 說明 |
|---|---|
| `safe_route.py` | 主程式(地理編碼 → 路由 → 警方資料 → 評分 → 地圖/摘要/JSON) |
| `forecast.py` | 治安預報、區段概況、自保建議的規則(全部公開、可改) |
| `fetch_mask_data.py` | 抓取 TfL 典型人流與 UKHSA 監測快照,寫入 `data/mask/mask_pack.json` |
| `data/mask/` | 口罩層快照與來源紀錄(`sources_log.json`) |
| `build_simulator.py` + `simulator_template.html` | 把結果內嵌成單檔 `simulator.html`(含口罩層) |
| `screenshot.py` | 用 headless Chromium 產生 PNG |
| `simulator.html` | **模擬器**(內嵌 Leaflet 與資料,雙擊即可開;底圖需要網路,離線時只缺底圖) |
| `output/*_map.html / *_map.png` | 各路線的互動地圖與截圖 |
| `output/*_summary.txt / *_result.json` | 文字摘要與完整結果 |
| `output/simulator_midway.png`, `simulator_alert.png` | 模擬器中途與「通知家人(模擬)」截圖 |

## 怎麼跑
```bash
cd /workspace/side-pro/uk-safe-route
python3 -m venv .venv && . .venv/bin/activate
pip install folium shapely pyproj requests playwright matplotlib && playwright install chromium

# 範例場景
python safe_route.py --preset manchester-arena        # Piccadilly 車站 → Manchester Arena
python safe_route.py --preset manchester-deansgate    # Piccadilly 車站 → Deansgate 車站
python safe_route.py --preset london-waterloo-covent  # Waterloo 車站 → Covent Garden

# 自訂(地名走 Nominatim;也可用經緯度)
python safe_route.py --from "Euston Station, London" --to "Soho, London" --name euston-soho
python safe_route.py --from-latlon 53.4772,-2.2309 --to-latlon 53.4883,-2.2447 --name x

python fetch_mask_data.py             # 更新 TfL / UKHSA 快照(無金鑰)
python build_simulator.py [名稱...]   # 重新產生 simulator.html(預設三個範例)
python screenshot.py                  # 重新截圖
```

## 方法
1. **地理編碼**:OpenStreetMap Nominatim(每秒最多 1 次,已快取)。
2. **路線**:`routing.openstreetmap.de/routed-foot`(OSRM 軟體、真正的步行路網)的 `alternatives=true`。
   (官方示範站 `router.project-osrm.org` 只有汽車路網,所以沒用。)若只回 1–2 條,會用「繞經中途點」補出差異夠大的路線,並在摘要標示為「via 中途點繞路」。
3. **犯罪資料**:`data.police.uk/api/crimes-street/all-crime?poly=...`,把路線切成約 600 公尺小段、各自外擴 120 公尺查詢,以 id 去重,取最近約 6 個月(每次呼叫間隔 ≥0.15 秒,遠低於 15 req/s 上限;結果快取在 `data/`)。
4. **評分**:路線 75 公尺內的犯罪,依類別加權(搶劫 4;暴力、隨身物竊盜、持武器 3;妨害公共秩序 2.5;其餘 1–1.5),除以公里數。每 100 公尺一段,分數高於(平均 + 1 個標準差)者標為「熱點段」。權重為主觀假設,可在 `safe_route.py` 的 `WEIGHTS` 修改。
5. **治安預報**(`forecast.py`):以「每公里每月加權分數」分級:<25 良好、<60 普通、<120 留意、其餘 危險。再依時段(白天/傍晚/深夜)與平日/週末調整各類別權重(例如深夜暴力 ×1.8)。**倍率與門檻是假設值**,因為警方資料只有月份、沒有時刻。
6. **資料覆蓋檢查**:查路線中點 1 英里內每月紀錄數;少於 100 筆就標為「資料不足」,不給正式評級(見下方限制)。
7. **口罩／擁擠層**(與治安評分獨立):
   - 每段步行路先看**密閉程度**:一般戶外步行低;靠近鐵路／地鐵車站出入口(距離在車站半徑內,越近越高);若改乘地鐵／火車則視為密閉車廂。
   - **倫敦人流**:使用 TfL Crowding API 的**典型週間曲線**(15 分鐘一筆、0–1 的 `percentageOfBaseLine`),免 API 金鑰。實際採用 `GET https://api.tfl.gov.uk/crowding/{naptan}`(回傳七日 × 96 時段)。另試過 `.../crowding/{naptan}/MONDAY`(HTTP 400,`Invalid Day of week`,未採用)與 `.../crowding/{naptan}/Live`(HTTP 200 但 `dataAvailable: false`,即時人流不可用,未採用)。平日對應 Monday 曲線、週末對應 Saturday。若出發時刻落在該站公布的上午／下午尖峰帶,且當日峰值夠高,會把擁擠度視為至少「偏忙」。
   - **大曼徹斯特人流**:沒有與 TfL 同等、免金鑰的公開車站人流 API,改用**標示清楚的尖峰啟發式**(平日 07:30–09:30、16:30–18:30 為尖峰;週末午後中等)。不是實測人數。
   - **季節／感染因子**:優先取 UKHSA 資料儀表板公開 API(`api.ukhsa-dashboard.data.gov.uk`)英格蘭全國的流感週 PCR 陽性率(`influenza_testing_positivityByWeek`)與 COVID 七日陽性率(`COVID-19_testing_positivity7DayRolling`),連同資料日期一併快照,再換成約 0.92–1.25 的倍率。若 API 無法取得,改用依月份的季節啟發式,並在畫面上標明。
   - 路段分數 ≈ `100 × 密閉程度 × (0.35 + 0.65 × 擁擠) × 感染因子`。門檻:<36 不用戴、<62 可戴可不戴、其餘 建議戴。模擬器摘要列「建議戴口罩的段落：X 分鐘」,並提供「若改乘地鐵」的密閉交通比較。小提醒:深色 KN95／FFP2 較不顯眼,建議只在高風險段戴上。

## 自保建議(英國合法)
個人防身警報器、充滿電的手機並開位置分享(Google 地圖 / Apple 尋找 / what3words)、小手電筒、犯罪識別染料噴霧(forensic marking dye,例如 Farb-Tex 類;買前確認成分不含辣椒素/CS 等刺激物)、貴重物品收內袋;並盡量走照明充足的主幹道、天黑後避開被標示的熱點段、評級「危險」時改搭公車/計程車。

> ⚠ **在英國,胡椒噴霧、CS 催淚噴霧、電擊槍 (taser)、刀具,以及任何為了防身而攜帶、準備用來傷人的物品,攜帶都是違法的。** 本工具不會建議這些東西。以上為一般資訊,非法律意見,請以 gov.uk 為準。

## 限制(很重要)
- **大曼徹斯特警察局 (GMP) 的公開街頭犯罪資料嚴重不完整**:實測 Piccadilly 附近 1 英里內每月只有約 2–11 筆(倫敦同樣範圍每月約 3,400–4,100 筆),因此曼徹斯特的評分、排名、熱點**不具參考價值**,工具會標示「資料不足」。這是資料來源問題,不是程式 bug。倫敦(大都會警察局)資料完整,可作較有意義的示範。
- 警方資料是**每月、已匿名化到街道上最近的點**(不是真實發生位置),約有 **2 個月延遲**,且**沒有時刻**:時段、週末倍率是假設,不是統計。
- 犯罪數沒有除以人流量:市中心人多,分數天生偏高。分數代表「相對的警方紀錄密度」,不是你遇到事故的機率。
- 最近一個月(目前為 2026-09)資料常常尚未補齊。月趨勢在樣本少(<12 件)時不顯示。
- 路線來自 OSM 公開路由伺服器,可能不是最佳或最安全的路,也沒有路燈、營業中店家、人流資料。
- 區段概況**只看地點與犯罪類別**,不含任何種族、國籍或人口特徵分析。
- 模擬器的「通知家人」是**純模擬**,不會傳送任何訊息。
- 口罩層是**啟發式一般參考**,不是個人感染風險或疫苗效力的評估,也不能代替 NHS／UKHSA 指引。TfL 數字是「典型日」而非當下人流;曼徹斯特人流是尖峰啟發式。感染因子來自全國監測(或季節假設),不是你沿途的即時疫情。

## 下一步想法
- 治安時段加權若有更細的公開人流(店家營業時間、夜間人潮)再納入;口罩層已使用 TfL 典型曲線,待即時 Crowding 恢復後可加「今日」對照;
- 加入路燈(各地方政府開放資料)與 OSM「營業中店家」密度,夜間避開暗路;
- 真正的簽到/警示功能(LINE/Telegram bot + 位置分享連結,需使用者同意);
- 把「起點—終點」輸入直接做進模擬器、手機 PWA;
- 找替代資料源補足曼徹斯特;加入公車/電車/計程車替代方案比較。
