"""Aggregate a disposable Radarr response without buffering the catalogue."""
import json
import time

CHUNK_BYTES = 8192
MAX_BYTES = 32 * 1024 * 1024
MAX_ROW_BYTES = 64 * 1024
MAX_ROWS = 10_000
MAX_DEPTH = 32
WHITESPACE = b" \t\r\n"


def reject_constant(_value):
    raise ValueError("Non-JSON constant in native film row.")


def count_movie_stream(read, *, max_bytes=MAX_BYTES, max_row_bytes=MAX_ROW_BYTES,
                       max_rows=MAX_ROWS, deadline=None):
    """Return sanitized metrics only after validating the complete array and EOF."""
    state = "array"
    total = peak = 0
    identifiers = set()
    row = bytearray()
    stack = []
    quoted = escaped = False
    while True:
        if deadline is not None and time.monotonic() >= deadline:
            raise TimeoutError("Native film stream exceeded its time limit.")
        chunk = read(min(CHUNK_BYTES, max_bytes - total + 1))
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise ValueError("Native film stream exceeded its byte limit.")
        for byte in chunk:
            if state == "object":
                if len(row) >= max_row_bytes:
                    raise ValueError("Native film row exceeded its byte limit.")
                row.append(byte)
                if quoted:
                    if escaped:
                        escaped = False
                    elif byte == 92:
                        escaped = True
                    elif byte == 34:
                        quoted = False
                    continue
                if byte == 34:
                    quoted = True
                elif byte in (123, 91):
                    if len(stack) >= MAX_DEPTH:
                        raise ValueError("Native film row exceeded its nesting limit.")
                    stack.append(125 if byte == 123 else 93)
                elif byte in (125, 93):
                    if byte != stack.pop():
                        raise ValueError("Mismatched native film row delimiter.")
                    if not stack:
                        value = json.loads(row.decode("utf-8"), parse_constant=reject_constant)
                        ident = value.get("id")
                        if type(ident) is not int or not 1 <= ident <= 2_147_483_647 or ident in identifiers:
                            raise ValueError("Invalid or repeated native film identity.")
                        identifiers.add(ident)
                        peak = max(peak, len(row))
                        row.clear()
                        del value
                        state = "delimiter"
                continue
            if byte in WHITESPACE:
                continue
            if state == "array" and byte == 91:
                state = "first"
            elif state in ("first", "item") and byte == 123:
                if len(identifiers) >= max_rows:
                    raise ValueError("Native film stream exceeded its row limit.")
                row.append(byte)
                stack.append(125)
                state = "object"
            elif state == "delimiter" and byte == 44:
                state = "item"
            elif state in ("first", "delimiter") and byte == 93:
                state = "end"
            else:
                raise ValueError("Invalid native film stream structure.")
    if state != "end":
        raise ValueError("Incomplete native film stream.")
    return {"rows": len(identifiers), "bytes": total, "maxRowBytes": peak}
