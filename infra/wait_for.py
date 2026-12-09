"""Wait for a TCP service before starting a container command."""

import socket
import sys
import time

host = sys.argv[1]
port = int(sys.argv[2])
deadline = time.monotonic() + 180

while time.monotonic() < deadline:
    try:
        with socket.create_connection((host, port), timeout=2):
            print(f"{host}:{port} is ready")
            raise SystemExit(0)
    except OSError:
        time.sleep(2)

raise SystemExit(f"Timed out waiting for {host}:{port}")
