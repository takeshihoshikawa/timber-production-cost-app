"""例の施業地の5つのシナリオの確かめる値を、実装（src/）とは別に手で計算する。

計算仕様（docs/calculation-model.md）の式と、費用データと出典（docs/data-provenance.md）の標準値を使い、
src/ のコードは呼ばない。結果は計算仕様 6章の「確かめる値」に書き、test/model-example.test.js で
実装の値と突き合わせる。

実行：uv run --no-project python scripts/hand_check_example.py
（標準ライブラリだけを使う）
"""

import math

# 公開版の標準値（費用データと出典）
SALARY = 3_610_000  # 円/人・年
BENEFITS = SALARY * 0.21  # 社会保険（事業主負担）：空欄なので 給与 × 21.0%
WORK_DAYS = 217
# 保有する人と機械は「シナリオの班に合わせる」：保有する人数 N と機械の台数は、シナリオごとにその班の人と機械そのもの。
# 一般管理費の年額：作者の計算表（Excel）の6費目。管理人件費だけプランナー1人分の 1,000万円
MANAGEMENT = 10_000_000 + 500_000 + 100_000 + 100_000 + 100_000 + 1_000_000
# 補助金：補助率 68%（間伐・作業道で共通。事業費の4/10、査定係数170）。例の施業地は定性間伐・10齢級・衛星通信なし。作業道は開設しない。
THINNING_RATE = 0.68
AREA = 10  # 施業面積 ha
# 静岡県 令和7年度 標準単価表 表4（衛星通信なし）の車両系・定性間伐の列。ha あたり販売材積の 10 m³ 刻みの行（千円/ha）。
# 10〜20 m³/ha の行から 80 m³/ha 以上の行まで。表から書き写した。
TABLE4_VEHICLE_SELECTIVE = [180, 254, 329, 403, 477, 551, 626, 700]
# 機械の回送費（静岡県 令和8年度 設計単価表 表7）：1台片道 ＝ 1時間の運転費用 ×（4.8 × 片道 km ＋ α）÷ 60 × 特大割増 1.6、搬入と搬出で2回。
# 車種：プロセッサ 15 t、フォワーダ 11 t、グラップルとバックホウ 6〜6.5 t。チェーンソーとウインチは数えない。
HAUL_KM = 20  # 作者の仮定値
TRUCKS = {"processor": (11_953, 27), "forwarder": (10_998, 21), "grapple": (8_329, 16), "backhoe": (8_329, 16)}


def haul(kind_name):
    if kind_name not in TRUCKS:
        return 0
    hourly, alpha = TRUCKS[kind_name]
    return hourly * (4.8 * HAUL_KM + alpha) / 60 * 1.6 * 2
OWNER_PAYMENT = 1_000  # 円/m³
DELIVERY = 2_000  # 円/m³
SALES_EXPENSE = 2_000  # 販売経費 円/m³（木材運搬費とは別）
HOURS = 6  # 標準実働

# 機械の費用の前提（今の実装の値を書き出した標準値）。修理費率・耐用時間・燃料は静岡県 設計基準 別表1
# （フォワーダ 4 t は区分 L4）。購入価格は、プロセッサとフォワーダが作者の試算（購入補助は高性能林業機械に 50%）、
# チェーンソーとグラップルが設計基準、ウインチが林野庁の事例、バックホウが農水省の損料算定表。
# バックホウの修理費率・耐用時間・燃料は作者の計算表（Excel）。燃料は円/日（燃料の消費量 × 単価）。
# 購入価格, 購入補助, 使用年数, 修理費率, 修理費算出用の耐用時間, 燃料 円/日
# 機械の年間稼働日数は持たない。償却の分母は作業者の勤務日数
MACHINES = {
    "chainsaw": (202_000, 0, 3, 0.85, 3330, 264 * 6),
    "processor": (20_000_000, 10_000_000, 6, 0.30, 7225, 332.1 * 6),
    "grapple": (8_500_000, 0, 6, 0.40, 8500, 376.1 * 6),
    "winch": (900_000, 0, 6, 0.0, 7200, 0),
    "forwarder": (12_500_000, 6_250_000, 6, 0.70, 5525, 458.5 * 6),
    "backhoe": (7_070_000, 0, 6, 0.40, 7200, 30 * 120),
}
# チェーンソーの機械損耗品費 20 円/m³（設計基準 別表1）。伐倒と手造材の材積に掛ける（台数では掛けない）。
CHAINSAW_WEAR = 20

# 材種の単価と比率（経営体の値。例の施業地は空欄なのでこれを使う）
PRICES = {"sugi": {"A": 15_000, "B": 12_000, "C": 7_000}, "hinoki": {"A": 20_000, "B": 15_000, "C": 7_000}}
RATIO = {"A": 0.3, "B": 0.3, "C": 0.2}  # 立木材積に対する割合。残りの 20% は林地残材

# 例の施業地（計算仕様 3章）
STANDING = {"sugi": 500, "hinoki": 500}  # 伐採する立木材積 m³
USED = sum(RATIO.values())  # 利用の割合（A＋B＋C）。換算率の欄の代わり
TREE = {s: (25, 21) for s in ("sugi", "hinoki")}  # 胸高直径 cm, 樹高 m（樹種を分けず1組）
DISTANCE = 200
WINCH_SHARE = 0.10  # ウインチの材積割合（計算仕様 4章の集材範囲の仮定）

# 東京スギの立木幹材積表の係数（林野庁 1970。stemv 1.0.0 の表と同じ値を、表から書き写した）。樹種を分けずに使う
STEM = [(0, 11, -4.172632, 1.753904, 1.040853), (11, 31, -4.219069, 1.849344, 1.008086),
        (31, 41, -4.211821, 1.944187, 0.894801), (41, 999, -3.921218, 1.600066, 1.075361)]


def tree_volume(species):
    d, h = TREE[species]
    for lo, hi, a, b, c in STEM:
        if lo <= d < hi:
            return 10 ** (a + b * math.log10(d) + c * math.log10(h))
    raise ValueError


V = {s: STANDING[s] * USED for s in STANDING}  # 販売材積（林地残材を除く）
SALES_VOLUME = sum(V.values())
SALES = sum(STANDING[s] * RATIO[g] * PRICES[s][g] for s in V for g in RATIO)

# 日生産性（計算仕様 4章・7章）
UP = 150 / 360  # 方向未指定：下方向の左右105度まで（210度）が下方、残りが上方
FELL_CONST = {"sugi": 69.5 * (1 - UP) + 132.6 * UP, "hinoki": 106.5 * (1 - UP) + 228.2 * UP}


def fell_per_person(s):
    d, _ = TREE[s]
    seconds = 1.12 * d ** 1.25 + FELL_CONST[s]
    return tree_volume(s) * USED * 3600 / (seconds * 1.388) * HOURS * 0.668


def processor_daily(s):
    v = tree_volume(s)
    return v * USED * 3600 / (72.97 * v + 197.38) * HOURS


def hand_buck_per_person(s):
    return 29.994 * (tree_volume(s) * USED) ** 0.4796


DIRECT_DAILY = 13.63 * HOURS * USED  # グラップル直取り（佐久）
WINCH_SOLO_DAILY = 5.80 * HOURS * USED  # ウインチ1人（佐久2）

# フォワーダ 4 t（長野・信州新町の要素作業。計算仕様 4章）
NAGANO_SECONDS, NAGANO_VOLUME, NAGANO_DISTANCE = 12_956, 31.39, 259.01
EMPTY_KMH = 3.6 * NAGANO_DISTANCE * 7 / (NAGANO_SECONDS * 0.14)
LOADED_KMH = 3.6 * NAGANO_DISTANCE * 7 / (NAGANO_SECONDS * 0.10)
LOADING = NAGANO_SECONDS * 0.39 / NAGANO_VOLUME  # 秒/m³
UNLOADING = NAGANO_SECONDS * 0.37 / NAGANO_VOLUME
LOAD = 4 * 0.90 / 0.80  # 4.5 m³/回
CYCLE = 3.6 * DISTANCE / EMPTY_KMH + LOAD * LOADING + 3.6 * DISTANCE / LOADED_KMH + LOAD * UNLOADING
FORWARDER_DAILY = LOAD * 3600 / CYCLE * HOURS

# 5つのシナリオの割り当て
# 行：(行の id, 担当の作業者, 使う機械, 必要日数)。必要日数は担当人数で決まる。


def fell_days(n):
    return sum(V[s] / (fell_per_person(s) * n) for s in V)


def hand_buck_days(n):
    return sum(V[s] / (hand_buck_per_person(s) * n) for s in V)


PROCESS_DAYS = sum(V[s] / processor_daily(s) for s in V)
DIRECT_DAYS = SALES_VOLUME * (1 - WINCH_SHARE) / DIRECT_DAILY
WINCH_DAYS = SALES_VOLUME * WINCH_SHARE / WINCH_SOLO_DAILY
CARRY_DAYS = SALES_VOLUME / FORWARDER_DAILY

PLANS = {
    "(1) 機械造材": [
        ("fell", ["A"], ["chainsaw:1"], fell_days(1)),
        ("winch", ["B"], ["grapple:1", "winch:1"], WINCH_DAYS),
        ("process", ["B"], ["processor:1"], PROCESS_DAYS),
        ("carry", ["C"], ["forwarder:1"], CARRY_DAYS),
    ],
    "(2) 手造材": [
        ("fell", ["A"], ["chainsaw:1"], fell_days(1)),
        ("direct", ["B"], ["grapple:1"], DIRECT_DAYS),
        ("winch", ["B"], ["grapple:1", "winch:1"], WINCH_DAYS),
        ("handBuck", ["B", "C"], ["chainsaw:2", "chainsaw:3"], hand_buck_days(2)),
        ("carry", ["D"], ["forwarder:1"], CARRY_DAYS),
    ],
    "(3) 手造材＋伐倒2人（木寄せと造材を兼務）": [
        ("fell", ["A", "B"], ["chainsaw:1", "chainsaw:2"], fell_days(2)),
        ("direct", ["C"], ["grapple:1"], DIRECT_DAYS),
        ("winch", ["C"], ["grapple:1", "winch:1"], WINCH_DAYS),
        ("handBuck", ["C", "D"], ["chainsaw:3", "chainsaw:4"], hand_buck_days(2)),
        ("carry", ["E"], ["forwarder:1"], CARRY_DAYS),
    ],
    "(4) 手造材＋伐倒2人（木寄せと伐倒を兼務）": [
        ("fell", ["A", "B"], ["chainsaw:1", "chainsaw:2"], fell_days(2)),
        ("direct", ["A"], ["grapple:1"], DIRECT_DAYS),
        ("winch", ["A"], ["grapple:1", "winch:1"], WINCH_DAYS),
        ("handBuck", ["C", "D"], ["chainsaw:3", "chainsaw:4"], hand_buck_days(2)),
        ("carry", ["E"], ["forwarder:1"], CARRY_DAYS),
    ],
    # (5) は (1) に伐倒の人を足したシナリオ。機械造材のテンプレート（(3) は手造材のテンプレート）。
    "(5) 機械造材＋伐倒2人": [
        ("fell", ["A", "B"], ["chainsaw:1", "chainsaw:2"], fell_days(2)),
        ("winch", ["C"], ["grapple:1", "winch:1"], WINCH_DAYS),
        ("process", ["C"], ["processor:1"], PROCESS_DAYS),
        ("carry", ["D"], ["forwarder:1"], CARRY_DAYS),
    ],
}

# 日額（計算仕様 8章）
LABOR_RATE = (SALARY + BENEFITS) / WORK_DAYS
# 1人日あたりの一般管理費 ＝ 年額 ÷（勤務日数 × N）。N はシナリオの班の人数なので、シナリオごとに決まる。
YEARLY = {"management": MANAGEMENT}


def per_person_day(n_workers):
    return {k: v / (WORK_DAYS * n_workers) for k, v in YEARLY.items()}


def machine(kind):
    price, subsidy, life, repair, rated, fuel_day = MACHINES[kind]
    net = price - subsidy
    return {"depreciation": net / life, "daily": net / life / WORK_DAYS,
            "repair": price * repair / rated * HOURS, "fuel": fuel_day}  # 円/日。修理費は補助を引かない購入価格に掛ける


def kind(asset):
    return asset.split(":")[0]


SPLIT = ("fell", "handBuck")  # 1人1台のチェーンソーで別々に進める工程（忙しくない人が多く受け持つ）


def shares_of(rows):
    """分業する工程の人日を、担当者の日数がそろうように配る。行ごとに {作業者: 日数} を返す。"""
    shares = [{w: d for w in ws} for _, ws, _, d in rows]
    split = [i for i, (row_id, ws, _, _) in enumerate(rows) if row_id in SPLIT and len(ws) > 1]
    for _ in range(500):
        for i in split:
            _, ws, _, d = rows[i]
            total = d * len(ws)
            other = {w: sum(shares[j][w] for j in range(len(rows)) if j != i and w in shares[j]) for w in ws}
            # 水位 T を二分法で探す：Σ max(0, T − other) ＝ total
            lo, hi = 0.0, max(other.values()) + total
            for _ in range(200):
                mid = (lo + hi) / 2
                if sum(max(0.0, mid - other[w]) for w in ws) < total:
                    lo = mid
                else:
                    hi = mid
            shares[i] = {w: max(0.0, hi - other[w]) for w in ws}
    return shares


def evaluate(rows):
    workers = sorted({w for _, ws, _, _ in rows for w in ws})
    assets = sorted({m for _, _, ms, _ in rows for m in ms})
    shares = shares_of(rows)
    d_w = {w: sum(sh.get(w, 0) for sh in shares) for w in workers}
    # チェーンソーは並びの順に担当者1人1台。ほかの機械は工程の日数のあいだ使う。
    d_m = {}
    for (row_id, ws, ms, d), sh in zip(rows, shares):
        for k, m in enumerate(ms):
            use = sh[ws[k]] if row_id in SPLIT and len(ws) > 1 else d
            d_m[m] = d_m.get(m, 0) + use
    stage = {}
    for (row_id, _, _, d), sh in zip(rows, shares):  # 木寄せ（直取り）と木寄せは別の i として数える
        stage[row_id] = max(sh.values())
    hold = max([*stage.values(), *d_w.values(), *d_m.values()])
    crew = len(workers)

    # 作業した日の人件費・償却費（工程ごと）
    def use_of(i, k):  # 行 i の k 番目の機械を使う日数
        row_id, ws, _, d = rows[i]
        return shares[i][ws[k]] if row_id in SPLIT and len(ws) > 1 else d
    stage_work = {}
    for i, (row_id, ws, ms, d) in enumerate(rows):
        stage_work[row_id] = (d * len(ws) * LABOR_RATE
                              + sum(use_of(i, k) * machine(kind(m))["daily"] for k, m in enumerate(ms)))
    labor_work = sum(d * len(ws) * LABOR_RATE for _, ws, _, d in rows)
    depreciation_work = sum(use_of(i, k) * machine(kind(m))["daily"]
                            for i, (_, _, ms, _) in enumerate(rows) for k, m in enumerate(ms))
    # 待ち：作業者 w は H − d_w、機械 m は H − d_m。待たされた人・機械が受け持つ工程に、工程ごとの作業日数の比で配る。
    stage_wait = {row_id: 0.0 for row_id, _, _, _ in rows}
    waiting_labor = 0.0
    for w, dw in d_w.items():
        wait = hold - dw
        waiting_labor += wait * LABOR_RATE
        for i, (row_id, ws, _, _) in enumerate(rows):
            if w in ws:
                stage_wait[row_id] += wait * shares[i][w] / dw * LABOR_RATE
    waiting_machines = 0.0
    for m, dm in d_m.items():
        wait = hold - dm
        daily = machine(kind(m))["daily"]
        waiting_machines += wait * daily
        for i, (row_id, _, ms, _) in enumerate(rows):
            if m in ms:
                stage_wait[row_id] += wait * use_of(i, ms.index(m)) / dm * daily
    labor = labor_work + waiting_labor
    depreciation = depreciation_work + waiting_machines
    waiting = waiting_labor + waiting_machines
    repair = sum(d * sum(machine(kind(m))["repair"] for m in ms) for _, _, ms, d in rows)
    fuel = sum(d * sum(machine(kind(m))["fuel"] for m in ms) for _, _, ms, d in rows)
    # 伐倒も手造材も、例の施業地では全量（販売材積）を扱う
    wear = CHAINSAW_WEAR * SALES_VOLUME * sum(1 for row_id, _, _, _ in rows if row_id in ("fell", "handBuck"))
    running = repair + fuel + wear  # 変動費
    ppd = per_person_day(crew)  # 保有する人数 N ＝ 班の人数
    transport = sum(haul(kind(m)) for m in assets)  # 使う機械1台につき施業地ごとに1回
    overhead = ppd["management"] * crew * hold
    delivery = DELIVERY * SALES_VOLUME
    sales_expense = SALES_EXPENSE * SALES_VOLUME
    direct = labor + depreciation + repair + wear + fuel + transport
    cost = direct + overhead + delivery + sales_expense
    owner = OWNER_PAYMENT * SALES_VOLUME
    density = SALES_VOLUME / AREA
    unit = TABLE4_VEHICLE_SELECTIVE[min(7, int(density // 10) - 1)] * 1000
    subsidy = AREA * unit * THINNING_RATE
    profit = SALES + subsidy - cost - owner

    # 年間（計算仕様 9章）
    used = {}
    for m in assets:
        used[kind(m)] = used.get(kind(m), 0) + 1
    owned = dict(used)  # 保有する機械 ＝ 班で使う台数
    teams = min([crew // crew] + [owned[k] // n for k, n in used.items()])  # いつも 1
    limit_days = WORK_DAYS  # 機械は班と一緒に動くとみなし、勤務日数で数える
    per_team = SALES_VOLUME * limit_days / hold
    capacity = teams * per_team
    fixed = (crew * (SALARY + BENEFITS) + sum(owned[k] * machine(k)["depreciation"] for k in owned)
             + MANAGEMENT)
    margin = SALES / SALES_VOLUME + subsidy / SALES_VOLUME - OWNER_PAYMENT - DELIVERY - SALES_EXPENSE - (running + transport) / SALES_VOLUME
    return {
        "stage": stage, "d_w": d_w, "d_m": d_m, "hold": hold, "crew": crew,
        # 人件費・償却費は待ちの分を含む。うち待ち時間相当額を別に持つ。工程別は 作業した分 ＋ その工程の待ちの分
        "stageCost": {k: {"total": stage_work[k] + stage_wait[k], "waiting": stage_wait[k]} for k in stage_work},
        "cost": {"labor": labor, "laborWaiting": waiting_labor, "depreciation": depreciation,
                 "depreciationWaiting": waiting_machines,
                 "repairWear": repair + wear, "fuel": fuel, "transport": transport,
                 "overhead": overhead, "delivery": delivery, "salesExpense": sales_expense, "total": cost},
        "overheadRate": overhead / direct, "subsidy": subsidy, "profit": profit,
        "teams": teams, "limitDays": limit_days, "perTeam": per_team, "capacity": capacity,
        "idleWorkers": crew - teams * crew, "fixed": fixed, "margin": margin, "required": fixed / margin,
    }


def main():
    print("単木材積", {s: round(tree_volume(s), 4) for s in TREE})
    print("伐倒 m³/人日", {s: round(fell_per_person(s), 3) for s in TREE})
    print("プロセッサ m³/日", {s: round(processor_daily(s), 3) for s in TREE})
    print("手造材 m³/人日", {s: round(hand_buck_per_person(s), 3) for s in TREE})
    print("直取り", round(DIRECT_DAILY, 3), "ウインチ1人", round(WINCH_SOLO_DAILY, 3), "フォワーダ", round(FORWARDER_DAILY, 3))
    print("人の日額", round(LABOR_RATE, 2), "1人日あたり（3人・4人・5人）", {n: {k: round(v, 2) for k, v in per_person_day(n).items()} for n in (3, 4, 5)})
    print("販売材積", SALES_VOLUME, "売上", SALES)
    for name, rows in PLANS.items():
        r = evaluate(rows)
        print("\n##", name)
        print("工程の日数", {k: round(v, 4) for k, v in r["stage"].items()})
        print("作業者の日数", {k: round(v, 4) for k, v in r["d_w"].items()})
        print("機械の日数", {k: round(v, 4) for k, v in r["d_m"].items()})
        print("拘束日数 H", round(r["hold"], 4), "班の人数", r["crew"])
        print("費用", {k: round(v) for k, v in r["cost"].items()}, "一般管理費の率", round(r["overheadRate"], 4))
        print("工程別（人件費＋償却費、うち待ち）", {k: (round(v["total"]), round(v["waiting"])) for k, v in r["stageCost"].items()})
        print("補助", round(r["subsidy"]), "利益", round(r["profit"]))
        print("組める班", r["teams"], "年間の日数の上限", r["limitDays"], "班1つの年間能力", round(r["perTeam"], 1),
              "年間能力", round(r["capacity"], 1), "班に入らない作業者", r["idleWorkers"])
        print("年間の固定費", round(r["fixed"]), "限界利益", round(r["margin"], 2), "損益分岐点", round(r["required"], 1))
    # テストに貼るための丸めない値
    print("\nJSON")
    import json
    print(json.dumps({name: evaluate(rows) for name, rows in PLANS.items()}, ensure_ascii=False))


if __name__ == "__main__":
    main()
