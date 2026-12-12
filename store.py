"""玩家数据存储：JSON 文件 + DATA_DIR，原子写入。

从 server/store.js 等价迁移，业务规则（经验、金币、等级、签到、商店）保持不变。
"""
import json
import math
import os
import random
import re
import threading
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get("DATA_DIR", BASE_DIR / "data")).resolve()
DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = DATA_DIR / "users.json"

_lock = threading.RLock()
_users = {}

BACKGROUNDS = [
    {"id": "default", "name": "霓虹夜", "desc": "默认的赛博霓虹夜色，经典耐看。", "price": 0},
    {"id": "sakura", "name": "樱花雨", "desc": "粉紫色的春日花瓣，温柔一点。", "price": 200},
    {"id": "aurora", "name": "极光", "desc": "绿松石色的极地光带，清透冷静。", "price": 320},
    {"id": "ember", "name": "熔岩", "desc": "炽热的橙红余烬，燃烧斗志。", "price": 450},
    {"id": "ocean", "name": "深海", "desc": "静谧的蓝色深海，专注沉潜。", "price": 600},
    {"id": "galaxy", "name": "星海", "desc": "紫罗兰色的星河，浪漫而深邃。", "price": 800},
    {"id": "synthwave", "name": "合成波", "desc": "复古网格与落日，回到 80 年代。", "price": 1000},
]
BACKGROUND_MAP = {item["id"]: item for item in BACKGROUNDS}

ITEMS = [
    {
        "id": "bomb",
        "name": "轰炸",
        "icon": "炸",
        "desc": "立刻在对手棋盘底部塞入 4 行垃圾行。",
        "price": 400,
        "effect": "attack",
        "lines": 4,
    },
    {
        "id": "heavy",
        "name": "重压",
        "icon": "压",
        "desc": "立刻在对手棋盘底部塞入 6 行垃圾行。",
        "price": 650,
        "effect": "attack",
        "lines": 6,
    },
    {
        "id": "shield",
        "name": "护盾",
        "icon": "盾",
        "desc": "抵挡对手的下一次攻击，包括道具攻击。",
        "price": 500,
        "effect": "shield",
        "lines": 0,
    },
]
ITEM_MAP = {item["id"]: item for item in ITEMS}

CHECKIN_PRIZES = [100, 200, 300, 500, 800, 1000]
CHECKIN_WEIGHTS = [30, 25, 18, 12, 9, 6]
CHECKIN_DAILY_CAP = 1000

_TZ = ZoneInfo("Asia/Shanghai")


def _key_of(name):
    return str(name).strip().lower()


def _js_round(value):
    """与 JS Math.round 对齐（四舍五入，.5 向上）。"""
    if not math.isfinite(value):
        return value
    return int(math.floor(value + 0.5))


def _clamp_number(value, low, high):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return low
    if not math.isfinite(number):
        return low
    return min(high, max(low, _js_round(number)))


def _day_key(offset_days=0):
    return (datetime.now(_TZ) + timedelta(days=offset_days or 0)).strftime("%Y-%m-%d")


def _save_locked():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = DB_PATH.with_suffix(".tmp")
    tmp.write_text(
        json.dumps({"users": list(_users.values())}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    os.replace(tmp, DB_PATH)


def flush():
    with _lock:
        _save_locked()


def load():
    global _users
    try:
        raw = json.loads(DB_PATH.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return
    except Exception as exc:  # 损坏文件不应阻塞启动
        print(f"[store] load failed: {exc}")
        return

    loaded = {}
    for user in raw.get("users") or []:
        if not isinstance(user, dict) or not isinstance(user.get("username"), str):
            continue
        if not isinstance(user.get("coins"), (int, float)):
            user["coins"] = 200
        if not isinstance(user.get("owned"), list) or not user["owned"]:
            user["owned"] = ["default"]
        if not user.get("background"):
            user["background"] = "default"
        if not isinstance(user.get("items"), dict):
            user["items"] = {}
        loaded[_key_of(user["username"])] = user
    _users = loaded
    print(f"[store] loaded {len(_users)} player(s)")


def normalize_name(raw):
    if not isinstance(raw, str):
        return ""
    cleaned = re.sub(r"[\u0000-\u001f\u007f]", "", raw)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:12]


def level_info(exp):
    level = 1
    base = 0
    need = 120
    while exp >= base + need:
        base += need
        level += 1
        need = 120 + (level - 1) * 80
    return {
        "level": level,
        "levelExp": max(0, exp - base),
        "nextExp": need,
        "levelBase": base,
    }


def _checkin_info(user):
    today = _day_key(0)
    return {
        "canSpin": user.get("lastSpinDate") != today,
        "lastPrize": user.get("lastPrize") or 0,
        "streak": user.get("checkinStreak") or 0,
        "dailyCap": CHECKIN_DAILY_CAP,
        "today": today,
    }


def _item_counts(user):
    stored = user.get("items") if isinstance(user.get("items"), dict) else {}
    return {
        item["id"]: max(0, int(_clamp_number(stored.get(item["id"]), 0, 100000)))
        for item in ITEMS
    }


def profile(user):
    return {
        "username": user["username"],
        "games": user.get("games") or 0,
        "wins": user.get("wins") or 0,
        "losses": user.get("losses") or 0,
        "totalLines": user.get("totalLines") or 0,
        "bestScore": user.get("bestScore") or 0,
        "exp": user.get("exp") or 0,
        "coins": user.get("coins") or 0,
        "owned": user["owned"] if isinstance(user.get("owned"), list) and user["owned"] else ["default"],
        "background": user.get("background") or "default",
        "items": _item_counts(user),
        "checkin": _checkin_info(user),
        **level_info(user.get("exp") or 0),
    }


def get_or_create(name):
    normalized = normalize_name(name)
    if not normalized:
        return None
    key = _key_of(normalized)
    with _lock:
        user = _users.get(key)
        if not user:
            user = {
                "username": normalized,
                "createdAt": int(datetime.now().timestamp() * 1000),
                "games": 0,
                "wins": 0,
                "losses": 0,
                "totalLines": 0,
                "bestScore": 0,
                "exp": 0,
                "coins": 200,
                "owned": ["default"],
                "background": "default",
            }
            _users[key] = user
            _save_locked()
        return user


def get_profile(name):
    with _lock:
        user = _users.get(_key_of(name))
        return profile(user) if user else None


def safe_stats(stats):
    data = stats if isinstance(stats, dict) else {}
    return {
        "score": _clamp_number(data.get("score"), 0, 10000000),
        "lines": _clamp_number(data.get("lines"), 0, 100000),
        "level": _clamp_number(data.get("level"), 1, 999),
    }


def exp_for(stats, did_win):
    s = safe_stats(stats)
    return _js_round(30 + s["lines"] * 2 + s["score"] / 60 + (100 if did_win else 0))


def coins_for(stats, did_win):
    s = safe_stats(stats)
    return _js_round(20 + s["lines"] * 3 + s["score"] / 80 + (60 if did_win else 0))


def _apply_result(user, stats, did_win, exp_gain, coin_gain):
    s = safe_stats(stats)
    user["games"] = user.get("games") or 0
    user["games"] += 1
    if did_win:
        user["wins"] = (user.get("wins") or 0) + 1
    else:
        user["losses"] = (user.get("losses") or 0) + 1
    user["totalLines"] = (user.get("totalLines") or 0) + s["lines"]
    user["bestScore"] = max(user.get("bestScore") or 0, s["score"])
    user["exp"] = (user.get("exp") or 0) + exp_gain
    user["coins"] = (user.get("coins") or 0) + coin_gain


def record_match(winner, loser, winner_stats, loser_stats):
    with _lock:
        winner_user = _users.get(_key_of(normalize_name(winner)))
        loser_user = _users.get(_key_of(normalize_name(loser)))
        if winner_user is None:
            winner_user = get_or_create(winner)
        if loser_user is None:
            loser_user = get_or_create(loser)
        if not winner_user or not loser_user:
            raise ValueError("invalid players")

        winner_before = level_info(winner_user.get("exp") or 0)["level"]
        loser_before = level_info(loser_user.get("exp") or 0)["level"]

        winner_gain = exp_for(winner_stats, True)
        loser_gain = exp_for(loser_stats, False)
        winner_coins = coins_for(winner_stats, True)
        loser_coins = coins_for(loser_stats, False)

        _apply_result(winner_user, winner_stats, True, winner_gain, winner_coins)
        _apply_result(loser_user, loser_stats, False, loser_gain, loser_coins)
        _save_locked()

        return {
            "winnerProfile": profile(winner_user),
            "loserProfile": profile(loser_user),
            "winnerGain": winner_gain,
            "loserGain": loser_gain,
            "winnerCoins": winner_coins,
            "loserCoins": loser_coins,
            "winnerLevelUp": level_info(winner_user["exp"])["level"] > winner_before,
            "loserLevelUp": level_info(loser_user["exp"])["level"] > loser_before,
        }


def record_local(username, stats, mode, won):
    with _lock:
        user = _users.get(_key_of(username))
        if not user:
            return {"ok": False, "error": "玩家不存在"}
        before = level_info(user.get("exp") or 0)["level"]
        s = safe_stats(stats)
        did_win = mode == "ai" and bool(won)
        exp_gain = exp_for(s, did_win)
        coin_gain = coins_for(s, did_win)

        user["games"] = (user.get("games") or 0) + 1
        if mode == "ai":
            if did_win:
                user["wins"] = (user.get("wins") or 0) + 1
            else:
                user["losses"] = (user.get("losses") or 0) + 1
        user["totalLines"] = (user.get("totalLines") or 0) + s["lines"]
        user["bestScore"] = max(user.get("bestScore") or 0, s["score"])
        user["exp"] = (user.get("exp") or 0) + exp_gain
        user["coins"] = (user.get("coins") or 0) + coin_gain
        _save_locked()

        return {
            "ok": True,
            "mode": mode,
            "won": did_win,
            "profile": profile(user),
            "expGained": exp_gain,
            "coinsGained": coin_gain,
            "levelUp": level_info(user["exp"])["level"] > before,
        }


def buy_background(username, background_id):
    with _lock:
        user = _users.get(_key_of(username))
        if not user:
            return {"ok": False, "error": "玩家不存在"}
        item = BACKGROUND_MAP.get(background_id)
        if not item:
            return {"ok": False, "error": "背景不存在"}
        if not isinstance(user.get("owned"), list):
            user["owned"] = ["default"]
        if background_id in user["owned"]:
            return {"ok": False, "error": "已经拥有该背景"}
        if (user.get("coins") or 0) < item["price"]:
            return {"ok": False, "error": "金币不足"}

        user["coins"] = (user.get("coins") or 0) - item["price"]
        user["owned"].append(background_id)
        user["background"] = background_id
        _save_locked()
        return {"ok": True, "profile": profile(user), "purchased": item}


def equip_background(username, background_id):
    with _lock:
        user = _users.get(_key_of(username))
        if not user:
            return {"ok": False, "error": "玩家不存在"}
        if not isinstance(user.get("owned"), list):
            user["owned"] = ["default"]
        if background_id not in user["owned"]:
            return {"ok": False, "error": "还没有拥有这个背景"}
        user["background"] = background_id
        _save_locked()
        return {"ok": True, "profile": profile(user)}


def spin_wheel(username):
    with _lock:
        user = _users.get(_key_of(username))
        if not user:
            return {"ok": False, "error": "玩家不存在"}
        today = _day_key(0)
        if user.get("lastSpinDate") == today:
            return {"ok": False, "error": "今天已经签到过了，明天再来"}

        total_weight = sum(CHECKIN_WEIGHTS)
        roll = random.random() * total_weight
        index = len(CHECKIN_PRIZES) - 1
        for i, weight in enumerate(CHECKIN_WEIGHTS):
            roll -= weight
            if roll < 0:
                index = i
                break

        prize = min(CHECKIN_DAILY_CAP, CHECKIN_PRIZES[index])
        yesterday = _day_key(-1)
        user["checkinStreak"] = (
            (user.get("checkinStreak") or 0) + 1 if user.get("lastSpinDate") == yesterday else 1
        )
        user["lastSpinDate"] = today
        user["lastPrize"] = prize
        user["coins"] = (user.get("coins") or 0) + prize
        _save_locked()

        return {
            "ok": True,
            "prize": prize,
            "index": index,
            "streak": user["checkinStreak"],
            "dailyCap": CHECKIN_DAILY_CAP,
            "profile": profile(user),
        }


def buy_item(username, item_id):
    with _lock:
        user = _users.get(_key_of(username))
        if not user:
            return {"ok": False, "error": "玩家不存在"}
        item = ITEM_MAP.get(item_id)
        if not item:
            return {"ok": False, "error": "道具不存在"}
        if (user.get("coins") or 0) < item["price"]:
            return {"ok": False, "error": "金币不足"}
        if not isinstance(user.get("items"), dict):
            user["items"] = {}
        user["coins"] = (user.get("coins") or 0) - item["price"]
        user["items"][item_id] = (user["items"].get(item_id) or 0) + 1
        _save_locked()
        return {"ok": True, "profile": profile(user), "item": item}


def use_item(username, item_id):
    with _lock:
        user = _users.get(_key_of(username))
        if not user:
            return {"ok": False, "error": "玩家不存在"}
        item = ITEM_MAP.get(item_id)
        if not item:
            return {"ok": False, "error": "道具不存在"}
        if not isinstance(user.get("items"), dict):
            user["items"] = {}
        if (user["items"].get(item_id) or 0) <= 0:
            return {"ok": False, "error": "道具数量不足"}
        user["items"][item_id] -= 1
        _save_locked()
        return {"ok": True, "item": item, "profile": profile(user)}


def leaderboard(limit=10):
    with _lock:
        players = [profile(user) for user in _users.values()]
    players.sort(key=lambda p: (-p["exp"], -p["wins"], -p["bestScore"]))
    return players[:limit]


load()
