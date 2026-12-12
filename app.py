"""Tetris Arena 联机对战服务（Flask + Flask-SocketIO）。

从 Express + Socket.io 等价迁移：事件名、ack 回调与前端协议保持一致，
前端页面与样式未改动。数据使用 JSON 存到 DATA_DIR，不依赖任何数据库。
"""
import math
import os
import threading
import time
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory
from flask_socketio import SocketIO

import store

BASE_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = BASE_DIR / "public"

app = Flask(__name__, static_folder=str(PUBLIC_DIR), static_url_path="")
app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY", "tetris-arena")
socketio = SocketIO(app, cors_allowed_origins="*", async_mode="threading")

_state_lock = threading.RLock()
_online = set()
_waiting = []
_rooms = {}
_socket_room = {}
_usernames = {}
_room_seq = 0


@app.get("/healthz")
def healthz():
    return "ok", 200


@app.get("/api/health")
def api_health():
    with _state_lock:
        return jsonify(
            ok=True,
            online=len(_online),
            waiting=len(_waiting),
            matches=len(_rooms),
        )


@app.get("/")
def index():
    return send_from_directory(PUBLIC_DIR, "index.html")


def _args_data(args):
    return args[0] if args else None


def _payload(data):
    return data if isinstance(data, dict) else {}


def _username(sid):
    with _state_lock:
        return _usernames.get(sid)


def _active_room(sid):
    with _state_lock:
        room_id = _socket_room.get(sid)
        return _rooms.get(room_id) if room_id else None


def _emit(event, data, to=None):
    if to is not None and to not in _online:
        return
    socketio.emit(event, data, to=to)


def _clamp_lines(value):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return 0
    if not math.isfinite(number):
        return 0
    return max(0, min(8, int(math.floor(number + 0.5))))


def _emit_match_start(room):
    for index, player in enumerate(room["players"]):
        rival = room["players"][1 - index]
        _emit(
            "match_start",
            {
                "roomId": room["id"],
                "opponent": store.get_profile(rival["username"]),
                "you": store.get_profile(player["username"]),
            },
            to=player["socket_id"],
        )


def _try_match():
    global _room_seq
    created = []
    with _state_lock:
        _waiting[:] = [
            entry
            for entry in _waiting
            if entry["socket_id"] in _online and entry["socket_id"] not in _socket_room
        ]
        while len(_waiting) >= 2:
            first = _waiting.pop(0)
            second = _waiting.pop(0)
            if first["socket_id"] not in _online or second["socket_id"] not in _online:
                continue
            _room_seq += 1
            room = {
                "id": f"r{_room_seq}",
                "players": [
                    {
                        "socket_id": first["socket_id"],
                        "username": first["username"],
                        "stats": {"score": 0, "lines": 0, "level": 1},
                        "shield": False,
                    },
                    {
                        "socket_id": second["socket_id"],
                        "username": second["username"],
                        "stats": {"score": 0, "lines": 0, "level": 1},
                        "shield": False,
                    },
                ],
                "finished": False,
                "createdAt": int(time.time() * 1000),
            }
            _rooms[room["id"]] = room
            _socket_room[first["socket_id"]] = room["id"]
            _socket_room[second["socket_id"]] = room["id"]
            created.append(room)

    for room in created:
        _emit_match_start(room)
        print(
            "[match] {} vs {} ({})".format(
                room["players"][0]["username"],
                room["players"][1]["username"],
                room["id"],
            )
        )


def _finish_room(room, winner_id, loser_id, reason):
    if not room:
        return
    with _state_lock:
        if room.get("finished"):
            return
        room["finished"] = True

    winner = next((p for p in room["players"] if p["socket_id"] == winner_id), None)
    loser = next((p for p in room["players"] if p["socket_id"] == loser_id), None)
    if not winner or not loser:
        return

    result = None
    try:
        result = store.record_match(
            winner=winner["username"],
            loser=loser["username"],
            winner_stats=winner["stats"],
            loser_stats=loser["stats"],
        )
    except Exception as exc:
        print(f"[match] record failed: {exc}")

    common = {
        "roomId": room["id"],
        "reason": reason,
        "winnerStats": winner["stats"],
        "loserStats": loser["stats"],
    }

    if result:
        _emit(
            "match_end",
            {
                **common,
                "youWin": True,
                "profile": result["winnerProfile"],
                "opponentProfile": result["loserProfile"],
                "expGained": result["winnerGain"],
                "coinsGained": result["winnerCoins"],
                "levelUp": result["winnerLevelUp"],
            },
            to=winner["socket_id"],
        )
        _emit(
            "match_end",
            {
                **common,
                "youWin": False,
                "profile": result["loserProfile"],
                "opponentProfile": result["winnerProfile"],
                "expGained": result["loserGain"],
                "coinsGained": result["loserCoins"],
                "levelUp": result["loserLevelUp"],
            },
            to=loser["socket_id"],
        )
    else:
        _emit(
            "match_end",
            {**common, "youWin": True, "profile": store.get_profile(winner["username"])},
            to=winner["socket_id"],
        )
        _emit(
            "match_end",
            {**common, "youWin": False, "profile": store.get_profile(loser["username"])},
            to=loser["socket_id"],
        )

    with _state_lock:
        for player in room["players"]:
            _socket_room.pop(player["socket_id"], None)
        _rooms.pop(room["id"], None)

    socketio.emit("leaderboard", store.leaderboard())
    print(
        f"[match] {room['id']} finished: {winner['username']} beat "
        f"{loser['username']} ({reason})"
    )


@socketio.on("connect")
def handle_connect(*args):
    with _state_lock:
        _online.add(request.sid)


@socketio.on("disconnect")
def handle_disconnect(*args):
    sid = request.sid
    with _state_lock:
        _online.discard(sid)
        _usernames.pop(sid, None)
        _waiting[:] = [entry for entry in _waiting if entry["socket_id"] != sid]
        room_id = _socket_room.pop(sid, None)
        room = _rooms.get(room_id) if room_id else None
        rival = None
        if room and not room["finished"]:
            rival = next((p for p in room["players"] if p["socket_id"] != sid), None)

    if room and rival:
        _finish_room(room, rival["socket_id"], sid, "opponent_left")


@socketio.on("login")
def handle_login(*args):
    name = store.normalize_name(_payload(_args_data(args)).get("username"))
    if not name:
        return {"ok": False, "error": "请输入 1-12 个字符的昵称"}
    user = store.get_or_create(name)
    with _state_lock:
        _usernames[request.sid] = user["username"]
    result = {
        "ok": True,
        "profile": store.get_profile(user["username"]),
        "shop": store.BACKGROUNDS,
        "items": store.ITEMS,
    }
    _emit("leaderboard", store.leaderboard(), to=request.sid)
    return result


@socketio.on("buy_background")
def handle_buy_background(*args):
    name = _username(request.sid)
    if not name:
        return {"ok": False, "error": "请先登录"}
    return store.buy_background(name, _payload(_args_data(args)).get("id"))


@socketio.on("equip_background")
def handle_equip_background(*args):
    name = _username(request.sid)
    if not name:
        return {"ok": False, "error": "请先登录"}
    return store.equip_background(name, _payload(_args_data(args)).get("id"))


@socketio.on("spin_wheel")
def handle_spin_wheel(*args):
    name = _username(request.sid)
    if not name:
        return {"ok": False, "error": "请先登录"}
    result = store.spin_wheel(name)
    if result.get("ok"):
        print(f"[checkin] {name} +{result['prize']} coins (streak {result['streak']})")
    return result


@socketio.on("buy_item")
def handle_buy_item(*args):
    name = _username(request.sid)
    if not name:
        return {"ok": False, "error": "请先登录"}
    return store.buy_item(name, _payload(_args_data(args)).get("id"))


@socketio.on("use_item")
def handle_use_item(*args):
    sid = request.sid
    name = _username(sid)
    if not name:
        return {"ok": False, "error": "请先登录"}
    payload = _payload(_args_data(args))
    item = next((entry for entry in store.ITEMS if entry["id"] == payload.get("id")), None)
    if not item:
        return {"ok": False, "error": "道具不存在"}

    room = _active_room(sid)
    mode = payload.get("mode")
    if not room and mode != "ai":
        return {"ok": False, "error": "当前不在对局中"}
    if room and room["finished"]:
        return {"ok": False, "error": "对局已结束"}

    consumed = store.use_item(name, item["id"])
    if not consumed["ok"]:
        return consumed

    blocked = False
    if room:
        with _state_lock:
            me = next((p for p in room["players"] if p["socket_id"] == sid), None)
            rival = next((p for p in room["players"] if p["socket_id"] != sid), None)
            rival_sid = rival["socket_id"] if rival else None
            if me and rival:
                if item["effect"] == "shield":
                    me["shield"] = True
                elif rival["shield"]:
                    rival["shield"] = False
                    blocked = True

        if not me or not rival or rival_sid not in _online:
            return consumed
        if item["effect"] != "shield":
            if blocked:
                _emit("shield_block", {"self": False}, to=sid)
                _emit("shield_block", {"self": True}, to=rival_sid)
            else:
                _emit(
                    "garbage",
                    {"lines": item["lines"], "from": name, "item": True},
                    to=rival_sid,
                )

    return {
        "ok": True,
        "item": item,
        "effect": item["effect"],
        "lines": item.get("lines") or 0,
        "blocked": blocked,
        "profile": consumed["profile"],
    }


@socketio.on("find_match")
def handle_find_match(*args):
    sid = request.sid
    name = _username(sid)
    if not name:
        return {"ok": False, "error": "请先登录"}
    with _state_lock:
        if sid in _socket_room:
            return {"ok": False, "error": "你已在对局中"}
        if not any(entry["socket_id"] == sid for entry in _waiting):
            _waiting.append({"socket_id": sid, "username": name})
    _try_match()
    return {"ok": True}


@socketio.on("cancel_match")
def handle_cancel_match(*args):
    sid = request.sid
    with _state_lock:
        _waiting[:] = [entry for entry in _waiting if entry["socket_id"] != sid]
    return {"ok": True}


@socketio.on("attack")
def handle_attack(*args):
    sid = request.sid
    room = _active_room(sid)
    if not room or room["finished"]:
        return
    lines = _clamp_lines(_payload(_args_data(args)).get("lines"))
    if not lines:
        return

    with _state_lock:
        rival = next((p for p in room["players"] if p["socket_id"] != sid), None)
        rival_sid = rival["socket_id"] if rival else None
        blocked = bool(rival and rival["shield"])
        if blocked:
            rival["shield"] = False

    if not rival or rival_sid not in _online:
        return
    if blocked:
        _emit("shield_block", {"self": False}, to=sid)
        _emit("shield_block", {"self": True}, to=rival_sid)
        return
    _emit("garbage", {"lines": lines, "from": _username(sid)}, to=rival_sid)


@socketio.on("progress")
def handle_progress(*args):
    sid = request.sid
    room = _active_room(sid)
    if not room or room["finished"]:
        return
    with _state_lock:
        player = next((p for p in room["players"] if p["socket_id"] == sid), None)
        rival = next((p for p in room["players"] if p["socket_id"] != sid), None)
        if player:
            player["stats"] = store.safe_stats(_args_data(args))
    if player and rival:
        _emit(
            "opp_progress",
            {
                "score": player["stats"]["score"],
                "lines": player["stats"]["lines"],
                "level": player["stats"]["level"],
            },
            to=rival["socket_id"],
        )


@socketio.on("board")
def handle_board(*args):
    sid = request.sid
    room = _active_room(sid)
    if not room or room["finished"]:
        return
    cells = _payload(_args_data(args)).get("cells")
    if not isinstance(cells, str) or len(cells) > 1200:
        return
    with _state_lock:
        rival = next((p for p in room["players"] if p["socket_id"] != sid), None)
    if rival:
        _emit("opp_board", {"cells": cells}, to=rival["socket_id"])


@socketio.on("game_over")
def handle_game_over(*args):
    sid = request.sid
    room = _active_room(sid)
    if not room or room["finished"]:
        return
    with _state_lock:
        me = next((p for p in room["players"] if p["socket_id"] == sid), None)
        rival = next((p for p in room["players"] if p["socket_id"] != sid), None)
        if me:
            me["stats"] = store.safe_stats(_args_data(args))
    if not me or not rival:
        return
    _finish_room(room, rival["socket_id"], sid, "topout")


@socketio.on("finish_local")
def handle_finish_local(*args):
    sid = request.sid
    name = _username(sid)
    if not name:
        return {"ok": False, "error": "请先登录"}
    if _active_room(sid):
        return {"ok": False, "error": "联机对局进行中"}
    payload = _payload(_args_data(args))
    mode = "ai" if payload.get("mode") == "ai" else "solo"
    won = mode == "ai" and bool(payload.get("won"))
    result = store.record_local(username=name, stats=payload.get("stats"), mode=mode, won=won)
    if result.get("ok"):
        socketio.emit("leaderboard", store.leaderboard())
        print(f"[local] {name} {mode} {'win' if won else 'finish'} +{result['expGained']}exp")
    return result


@socketio.on("leave_match")
def handle_leave_match(*args):
    sid = request.sid
    room = _active_room(sid)
    if not room or room["finished"]:
        return
    with _state_lock:
        rival = next((p for p in room["players"] if p["socket_id"] != sid), None)
    if not rival:
        return
    _finish_room(room, rival["socket_id"], sid, "surrender")


@socketio.on("req_leaderboard")
def handle_req_leaderboard(*args):
    _emit("leaderboard", store.leaderboard(), to=request.sid)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "3000"))
    socketio.run(app, host="0.0.0.0", port=port, allow_unsafe_werkzeug=True)
