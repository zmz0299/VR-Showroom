"""Run with Calibration_Lab's Python. This test uses only a loopback fake source."""
import asyncio
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'Calibration_Lab'))
from agent.drivers import DirectThreePhaseSourceDriver
from backend.app.schemas import CommandRequest
from shared.models import DeviceConnectionConfig, SafetyPolicy
from tests.test_source_protocol import ack_frame, actual_output_frame


async def check():
    sent = []

    async def serve(reader, writer):
        try:
            while True:
                prefix = await reader.readexactly(3)
                cmd = prefix[2]
                frame = prefix + await reader.readexactly(108 if cmd == 2 else 2)
                assert frame[:2] == b'\x01\x92' and frame[-1] == 23
                assert frame[-2] == sum(frame[:-2]) & 255
                sent.append(frame)
                if cmd == 3 and len(sent) > 6:
                    break  # Drop the ACK. The agent must not repeat the start.
                writer.write(actual_output_frame() if cmd == 5 else ack_frame())
                await writer.drain()
        except asyncio.IncompleteReadError:
            pass
        finally:
            writer.close()

    server = await asyncio.start_server(serve, '127.0.0.1', 0)
    async with server:
        drv = DirectThreePhaseSourceDriver(DeviceConnectionConfig(transport='tcp_serial',
            host='127.0.0.1', port=server.sockets[0].getsockname()[1]))
        await drv.connect()
        payload = dict(voltage=[220, 110, 0], current=[5, 1, 0], frequency=50,
                       power_factor=0.5, load_mode='capacitive')
        for action in ('source_set_parameters', 'source_start', 'source_pause_current',
                       'source_stop', 'source_read_actual_output'):
            assert action in drv.get_capabilities().actions
            req = CommandRequest(device_id='SRC-001', session_id='test-session', action=action,
                                 parameters=payload if action == 'source_set_parameters' else {},
                                 idempotency_key='test-' + action)
            SafetyPolicy().validate_action(action, req.parameters, False, 'source', 'three_phase_source')
            response = await drv.execute_action(action, req.parameters_dict())
            assert response.acknowledged and not response.simulation
        assert [frame[2] for frame in sent] == [5, 2, 3, 12, 4, 5]
        assert sent[1][12:16] == b'5000'
        assert sent[1][26:38] == b'3000' * 3
        assert sent[1][-42:-12] == b'100000500000000100000200000000'
        try:
            await drv.execute_action('source_start', {})
            raise AssertionError('expected missing ACK')
        except ConnectionError:
            assert len(sent) == 7
        finally:
            await drv.disconnect()
    print('PASS: 01 92 source settings, start, pause, stop, read, missing ACK without replay')


asyncio.run(check())
