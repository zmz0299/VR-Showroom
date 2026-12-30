"""Local showroom reader. One actual-output query per request, no control session."""
import asyncio
import json
from pathlib import Path
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "Calibration_Lab"))
from agent.drivers import DirectThreePhaseSourceDriver
from shared.models import DeviceConnectionConfig


async def main():
    connection = DeviceConnectionConfig(host=sys.argv[1], port=int(sys.argv[2]), transport="tcp_serial")
    driver = DirectThreePhaseSourceDriver(connection)
    try:
        for request in sys.stdin:
            if request.strip() != "read":
                break
            # connect() already reads 05. Never start, change, or stop the output.
            read = driver.read_output_state if driver.online else driver.connect
            await asyncio.wait_for(read(), 2.5)
            print(json.dumps({**driver.last_reading.as_dict(), "sampled_at": time.time()}), flush=True)
    finally:
        await driver.disconnect()


if __name__ == "__main__":
    asyncio.run(main())
