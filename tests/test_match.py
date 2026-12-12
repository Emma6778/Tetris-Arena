"""联机对战接口测试：对真实运行的服务做端到端验证。

用法：
    python tests/test_match.py                 # 默认连 http://127.0.0.1:3001
    TEST_URL=http://127.0.0.1:3001 python tests/test_match.py

覆盖：健康检查、登录/商店、背景购买与切换、匹配、攻击、进度/棋盘同步、
对局结算、排行榜、签到、AI 单机结算、道具购买与使用、护盾抵挡。
"""
import os
import queue
import sys
import time
import urllib.request

import socketio

URL = (os.environ.get("TEST_URL") or "http://127.0.0.1:3001").rstrip("/")
SUFFIX = format(int(time.time() * 1000) % 10000, "04d")
NAME_A = f"测试甲{SUFFIX}"[:12]
NAME_B = f"测试乙{SUFFIX}"[:12]
EVENTS = (
    "match_start",
    "match_end",
    "garbage",
    "opp_progress",
    "opp_board",
    "leaderboard",
    "shield_block",
)
STRONG_STATS = {"score": 5000, "lines": 40, "level": 5}


class Client:
    def __init__(self):
        self.sio = socketio.Client(reconnection=False)
        self.queues = {event: queue.Queue() for event in EVENTS}
        for event in EVENTS:
            self.sio.on(event, self._handler(event))

    def _handler(self, event):
        def handle(data=None):
            self.queues[event].put(data)

        return handle

    def connect(self):
        self.sio.connect(URL, wait_timeout=5)

    def wait(self, event, timeout=5):
        try:
            return self.queues[event].get(timeout=timeout)
        except queue.Empty:
            raise AssertionError(f"等待事件 {event} 超时") from None

    def drain(self, event):
        while True:
            try:
                self.queues[event].get_nowait()
            except queue.Empty:
                return

    def call(self, event, data=None, timeout=5):
        if data is None:
            return self.sio.call(event, timeout=timeout)
        return self.sio.call(event, data, timeout=timeout)

    def emit(self, event, data=None):
        if data is None:
            self.sio.emit(event)
        else:
            self.sio.emit(event, data)

    def close(self):
        if self.sio.connected:
            self.sio.disconnect()


def check(condition, message):
    if not condition:
        raise AssertionError(message)


def check_health():
    with urllib.request.urlopen(f"{URL}/healthz", timeout=5) as resp:
        check(resp.status == 200, f"/healthz 返回 {resp.status}")
        check(resp.read().decode() == "ok", "/healthz 内容不是 ok")
    with urllib.request.urlopen(f"{URL}/", timeout=5) as resp:
        check(resp.status == 200, "首页不可用")
        check("俄罗斯方块" in resp.read().decode("utf-8"), "首页内容异常")
    print("✓ /healthz 与首页正常")


def login(client, name):
    result = client.call("login", {"username": name})
    check(result and result.get("ok"), "登录失败")
    check(result["profile"]["username"] == name, "登录昵称不一致")
    check(isinstance(result.get("shop"), list) and len(result["shop"]) >= 3, "未返回商店数据")
    check(isinstance(result.get("items"), list) and len(result["items"]) >= 3, "未返回道具数据")
    return result["profile"]


def pair(first, second, name_a, name_b):
    first.emit("find_match")
    second.emit("find_match")
    match_a = first.wait("match_start")
    match_b = second.wait("match_start")
    check(match_a["opponent"]["username"] == name_b, "A 看到的对手不对")
    check(match_b["opponent"]["username"] == name_a, "B 看到的对手不对")


def main():
    check_health()

    first, second = Client(), Client()
    first.connect()
    second.connect()
    try:
        profile_a = login(first, NAME_A)
        profile_b = login(second, NAME_B)
        print("✓ 登录成功（无密码），商店与道具数据已返回")

        buy = first.call("buy_background", {"id": "sakura"})
        check(buy.get("ok"), "购买背景失败")
        check(buy["profile"]["background"] == "sakura", "购买后未自动切换背景")
        check(buy["profile"]["coins"] == profile_a["coins"] - 200, "背景扣费不正确")
        equip = first.call("equip_background", {"id": "default"})
        check(equip.get("ok") and equip["profile"]["background"] == "default", "切换背景失败")
        print("✓ 商城购买与背景切换正常")

        pair(first, second, NAME_A, NAME_B)
        print("✓ 两名玩家匹配成功")

        first.emit("attack", {"lines": 3})
        garbage = second.wait("garbage")
        check(garbage["lines"] == 3 and garbage["from"] == NAME_A, "攻击未正确转发")
        print("✓ 消行攻击已转发到对手（+3 行）")

        second.emit("progress", {"score": 520, "lines": 6, "level": 2})
        progress = first.wait("opp_progress")
        check(progress["score"] == 520 and progress["lines"] == 6, "对手进度同步异常")
        print("✓ 对手进度同步正常")

        cells = "|".join(".........." for _ in range(20))
        second.emit("board", {"cells": cells})
        board = first.wait("opp_board")
        check(board["cells"] == cells, "对手棋盘快照异常")
        print("✓ 对手棋盘快照同步正常")

        first.emit("progress", STRONG_STATS)
        second.wait("opp_progress")
        second.emit("game_over", {"score": 1800, "lines": 14, "level": 2, "combo": 2})
        end_a = first.wait("match_end")
        end_b = second.wait("match_end")
        check(end_a["youWin"] is True and end_b["youWin"] is False, "胜负判定异常")
        check(end_a["profile"]["wins"] == profile_a["wins"] + 1, "胜场未增加")
        check(end_b["profile"]["games"] == profile_b["games"] + 1, "对局数未增加")
        check(end_a["expGained"] > 0 and end_b["expGained"] > 0, "经验结算异常")
        check(end_a["coinsGained"] > 0 and end_b["coinsGained"] > 0, "金币结算异常")
        check(end_a["profile"]["exp"] > profile_a["exp"], "胜者经验未增长")
        print(
            "✓ 对局结算正常（胜者 +{} EXP / +{} 金币，败者 +{} EXP / +{} 金币）".format(
                end_a["expGained"],
                end_a["coinsGained"],
                end_b["expGained"],
                end_b["coinsGained"],
            )
        )

        first.drain("leaderboard")
        first.emit("req_leaderboard")
        leaderboard = first.wait("leaderboard")
        names = [entry["username"] for entry in leaderboard] if isinstance(leaderboard, list) else []
        check(NAME_A in names and NAME_B in names, "排行榜数据异常")
        print(f"✓ 排行榜返回 {len(leaderboard)} 名玩家")

        spin = first.call("spin_wheel")
        check(spin.get("ok"), "签到失败")
        check(spin["prize"] > 0, "签到奖励异常")
        check(spin["profile"]["coins"] > end_a["profile"]["coins"], "签到金币未到账")
        again = first.call("spin_wheel")
        check(again.get("ok") is False, "同一天不应重复签到")
        print(f"✓ 每日签到正常（+{spin['prize']} 金币，连续 {spin['streak']} 天）")

        local = first.call("finish_local", {"mode": "ai", "won": True, "stats": STRONG_STATS})
        check(local.get("ok") and local["won"] is True, "AI 单机结算失败")
        check(local["expGained"] > 0 and local["coinsGained"] > 0, "单机奖励异常")
        print(f"✓ AI 单机结算正常（+{local['expGained']} EXP / +{local['coinsGained']} 金币）")

        shield = first.call("buy_item", {"id": "shield"})
        check(shield.get("ok"), "购买道具失败")
        check(shield["profile"]["items"]["shield"] == 1, "道具数量不正确")
        print("✓ 道具购买正常")

        pair(first, second, NAME_A, NAME_B)
        use = first.call("use_item", {"id": "shield", "mode": "online"})
        check(use.get("ok") and use["effect"] == "shield", "护盾使用失败")
        check(use["profile"]["items"]["shield"] == 0, "护盾未消耗")
        second.emit("attack", {"lines": 2})
        block_target = first.wait("shield_block")
        block_attacker = second.wait("shield_block")
        check(block_target["self"] is True, "被攻击方未收到护盾提示")
        check(block_attacker["self"] is False, "攻击方未收到格挡提示")
        print("✓ 护盾抵挡攻击正常")

        first.emit("progress", STRONG_STATS)
        second.wait("opp_progress")
        second.emit("game_over", {"score": 900, "lines": 8, "level": 2})
        end_a2 = first.wait("match_end")
        end_b2 = second.wait("match_end")
        check(end_a2["youWin"] is True and end_b2["youWin"] is False, "第二局结算异常")
        print("✓ 第二局结算正常")

        local2 = first.call("finish_local", {"mode": "ai", "won": True, "stats": STRONG_STATS})
        check(local2.get("ok"), "第二次 AI 结算失败")
        bomb = first.call("buy_item", {"id": "bomb"})
        check(bomb.get("ok"), "购买轰炸道具失败")
        use_bomb = first.call("use_item", {"id": "bomb", "mode": "ai"})
        check(use_bomb.get("ok") and use_bomb["effect"] == "attack", "AI 模式使用道具失败")
        check(use_bomb["lines"] == 4, "道具攻击行数异常")
        print("✓ 道具在 AI 模式下使用正常")

        print("\n全部联机测试通过")
        return 0
    finally:
        first.close()
        second.close()


if __name__ == "__main__":
    try:
        sys.exit(main())
    except AssertionError as exc:
        print(f"测试失败: {exc}", file=sys.stderr)
        sys.exit(1)
