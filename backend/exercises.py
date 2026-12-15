from fastapi import APIRouter, HTTPException

router = APIRouter(tags=["exercises"])

EXERCISES = {
    "glute-bridge": {
        "safety": "Keep your lower back relaxed; stop if you feel pinching in your hips or back.",
        "name": "Glute Bridge",
        "helps_with": "knees moving inward",
        "sets": "3 sets of 12",
        "steps": [
            "Lie flat on your back with your knees bent and feet flat on the floor, hip-width apart.",
            "Push down through your heels and lift your hips until your body forms a straight line from shoulders to knees.",
            "Hold at the top for 2 seconds while squeezing your glutes, then lower slowly.",
        ],
    },
    "wall-sit": {
        "name": "Wall Sit",
        "helps_with": "thigh strength and knee stability",
        "sets": "3 holds of 30 seconds",
        "steps": [
            "Stand with your back flat against a smooth wall and your feet about two steps forward.",
            "Slide your back down the wall until your knees are bent at a comfortable angle, keeping knees directly above your ankles.",
            "Hold steady without letting your knees cave inward, then push back up to stand.",
        ],
    },
    "single-leg-balance": {
        "name": "Single-Leg Balance",
        "helps_with": "side-to-side hip and ankle balance",
        "sets": "3 holds of 30 seconds per leg",
        "steps": [
            "Stand tall near a wall or chair for light support if needed, and lift one foot slightly off the floor.",
            "Keep a tiny bend in your standing knee and keep your hips level without tilting to one side.",
            "Hold steady while looking straight ahead, then switch legs.",
        ],
    },
    "slow-squat": {
        "name": "Slow Tempo Squat",
        "helps_with": "knee alignment during bending",
        "sets": "3 sets of 8",
        "steps": [
            "Stand with your feet shoulder-width apart and toes pointed slightly outward.",
            "Push your hips back and bend your knees slowly for 3 full seconds while keeping your kneecaps aimed over your middle toes.",
            "Pause for 1 second at the bottom, then stand back up smoothly.",
        ],
    },
    "soft-landing-practice": {
        "name": "Soft Landing Practice",
        "helps_with": "absorbing impact safely on jumps",
        "sets": "3 sets of 8",
        "steps": [
            "Rise up onto your tiptoes with your arms raised overhead.",
            "Drop quickly into a half-squat position, landing softly on the balls of your feet first and rolling onto your heels.",
            "Freeze for 2 seconds in the landing position with knees bent and pointed straight over your toes.",
        ],
    },
    "side-lying-leg-raise": {
        "name": "Side-Lying Leg Raise",
        "helps_with": "outer hip strength to stop knee cave-in",
        "sets": "3 sets of 12 per side",
        "steps": [
            "Lie on your side with your bottom leg slightly bent for balance and your top leg straight in line with your body.",
            "Keep your toes pointing forward and slowly lift your top leg about 30 centimeters toward the ceiling.",
            "Lower your leg back down with control over 2 seconds without rolling your hips backward.",
        ],
    },
    "step-down": {
        "name": "Controlled Step-Down",
        "helps_with": "single-leg knee control on stairs and landings",
        "sets": "3 sets of 8 per leg",
        "steps": [
            "Stand on a low step or thick book with one foot near the edge and the other foot hanging slightly off.",
            "Slowly bend your standing knee to tap your opposite heel gently onto the floor below.",
            "Keep your standing knee pointing straight forward—do not let it wobble inward—and push back up to the start.",
        ],
    },
    "calf-raise": {
        "name": "Double-Leg Calf Raise",
        "helps_with": "ankle stability and push-off control",
        "sets": "3 sets of 15",
        "steps": [
            "Stand tall with your feet hip-width apart and your fingertips lightly touching a wall or chair for balance.",
            "Press through the balls of both feet to lift your heels as high off the ground as comfortable.",
            "Pause for 1 second at the top, then lower your heels slowly back to the floor.",
        ],
    },
}


@router.get("/exercises")
def list_exercises():
    return EXERCISES


@router.get("/exercises/{exercise_id}")
def get_exercise(exercise_id: str):
    if exercise_id not in EXERCISES:
        raise HTTPException(status_code=404, detail="Exercise not found")
    return EXERCISES[exercise_id]


if __name__ == "__main__":
    import uvicorn
    from fastapi import FastAPI

    app = FastAPI()
    app.include_router(router)
    uvicorn.run(app, port=8001)