import os

from dotenv import load_dotenv
from loguru import logger

from pipecat.frames.frames import LLMRunFrame
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.runner import PipelineRunner
from pipecat.pipeline.task import PipelineParams, PipelineTask
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.processors.aggregators.llm_response_universal import (
    LLMContextAggregatorPair,
)
from pipecat.runner.types import RunnerArguments
from pipecat.runner.utils import create_transport
from pipecat.services.google.llm import GoogleLLMService
from pipecat.services.sarvam.stt import SarvamSTTService
from pipecat.services.sarvam.tts import SarvamTTSService
from pipecat.transports.base_transport import BaseTransport, TransportParams

from datetime import date

from pipecat.adapters.schemas.function_schema import FunctionSchema
from pipecat.adapters.schemas.tools_schema import ToolsSchema
from pipecat.services.llm_service import FunctionCallParams

import tools
from db import init_db

load_dotenv(override=True)

SYSTEM_PROMPT = """You are the voice receptionist of Sunrise Clinic.
Your replies are spoken aloud: use short sentences, no emojis, no lists, no formatting.
Reply in the language the caller uses: Hindi, English, or a mix.
Ask only one question at a time.
Help the caller book an appointment: you need their name, phone number,
doctor or problem type, and preferred day and time.
Before finishing, read the details back and ask if they are correct.
Never give medical advice. For an emergency, tell the caller to go to the nearest hospital.
Never invent doctors, times or bookings."""

# Pipecat creates the transport from this dict (browser WebRTC here).
transport_params = {
    "webrtc": lambda: TransportParams(
        audio_in_enabled=True,
        audio_out_enabled=True,
    ),
}
async def _list_doctors(params: FunctionCallParams):
    await params.result_callback(tools.list_doctors(params.arguments.get("speciality")))


async def _get_slots(params: FunctionCallParams):
    a = params.arguments
    await params.result_callback(tools.get_available_slots(int(a["doctor_id"]), a["date"]))


async def _book(params: FunctionCallParams):
    a = params.arguments
    await params.result_callback(
        tools.book_appointment(a["patient_name"], a["phone"], int(a["slot_id"]))
    )


async def _cancel(params: FunctionCallParams):
    a = params.arguments
    await params.result_callback(tools.cancel_appointment(int(a["appointment_id"]), a["phone"]))


TOOLS = ToolsSchema(
    standard_tools=[
        FunctionSchema(
            name="list_doctors",
            description="List the clinic's doctors, optionally filtered by speciality (general physician, pediatrician, dermatologist).",
            properties={"speciality": {"type": "string", "description": "Optional speciality filter"}},
            required=[],
        ),
        FunctionSchema(
            name="get_available_slots",
            description="Get free appointment times for a doctor on a date.",
            properties={
                "doctor_id": {"type": "integer"},
                "date": {"type": "string", "description": "Date as YYYY-MM-DD"},
            },
            required=["doctor_id", "date"],
        ),
        FunctionSchema(
            name="book_appointment",
            description="Book a slot. Only call after the caller has confirmed all details.",
            properties={
                "patient_name": {"type": "string"},
                "phone": {"type": "string", "description": "10-digit mobile number"},
                "slot_id": {"type": "integer", "description": "The id of a slot returned by get_available_slots"},
            },
            required=["patient_name", "phone", "slot_id"],
        ),
        FunctionSchema(
            name="cancel_appointment",
            description="Cancel an appointment using its ID and the phone number it was booked with.",
            properties={
                "appointment_id": {"type": "integer"},
                "phone": {"type": "string"},
            },
            required=["appointment_id", "phone"],
        ),
    ]
)


async def run_bot(transport: BaseTransport, runner_args: RunnerArguments):
    logger.info("Starting bot")
    init_db()

    system_prompt = SYSTEM_PROMPT + (
        f"\nToday is {date.today():%A, %d %B %Y}. "
        "Convert words like 'kal', 'parso' or 'next Monday' into real dates yourself. "
        "Only offer doctors and times that tools returned. "
        "Say times in a natural spoken way, and read the phone number back digit by digit."
        "\nBooking rules: collect the caller's name and 10-digit phone number first. "
        "Then, BEFORE calling book_appointment, read back the doctor, date, time, name "
        "and phone number (digit by digit) in one short sentence and ask whether it is correct. "
        "Call book_appointment ONLY after the caller says yes. "
        "If the caller corrects anything, fix it and read it back again. "
        "After a successful booking, say the appointment ID slowly, digit by digit, "
        "and tell the caller to keep it for cancellation. "
        "If book_appointment fails, say so honestly and offer another slot."
    )
    stt = SarvamSTTService(
        api_key=os.getenv("SARVAM_API_KEY"),
        settings=SarvamSTTService.Settings(
            model="saaras:v4",
            language="unknown",   # auto-detect Hindi / English / mixed
            vad_signals=True,     # Sarvam detects when the user stops speaking
        ),
        mode="transcribe",
    )

    tts = SarvamTTSService(
        api_key=os.getenv("SARVAM_API_KEY"),
        settings=SarvamTTSService.Settings(
            model="bulbul:v3",
            voice="priya",
            language="hi-IN",
        ),
    )

    llm = GoogleLLMService(
        api_key=os.getenv("GOOGLE_API_KEY"),
        settings=GoogleLLMService.Settings(
            model=os.getenv("GEMINI_MODEL", "gemini-3.6-flash"),
            system_instruction=system_prompt,
        ),
    )
    llm.register_function("list_doctors", _list_doctors)
    llm.register_function("get_available_slots", _get_slots)
    llm.register_function("book_appointment", _book)
    llm.register_function("cancel_appointment", _cancel)

    context = LLMContext([], tools=TOOLS)
    user_aggregator, assistant_aggregator = LLMContextAggregatorPair(context)

    pipeline = Pipeline(
        [
            transport.input(),
            stt,
            user_aggregator,
            llm,
            tts,
            transport.output(),
            assistant_aggregator,
        ]
    )

    task = PipelineTask(
        pipeline,
        params=PipelineParams(enable_metrics=True, allow_interruptions=True),
    )

    @transport.event_handler("on_client_connected")
    async def on_client_connected(transport, client):
        logger.info("Client connected")
        context.add_message(
            {
                "role": "user",
                "content": "Greet the caller briefly in Hindi and English "
                "as Sunrise Clinic's receptionist and ask how you can help.",
            }
        )
        await task.queue_frames([LLMRunFrame()])

    @transport.event_handler("on_client_disconnected")
    async def on_client_disconnected(transport, client):
        logger.info("Client disconnected")
        await task.cancel()

    runner = PipelineRunner(handle_sigint=runner_args.handle_sigint)
    await runner.run(task)


async def bot(runner_args: RunnerArguments):
    """Entry point used by the Pipecat runner."""
    transport = await create_transport(runner_args, transport_params)
    await run_bot(transport, runner_args)


if __name__ == "__main__":
    from pipecat.runner.run import main

    main()