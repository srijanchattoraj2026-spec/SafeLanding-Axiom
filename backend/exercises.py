from fastapi import APIRouter, HTTPException

router = APIRouter(tags=["exercises"])

# Keys are ids the frontend looks up; do not rename them.
EXERCISES = {
    "glute-bridge": {
        "name": "Hip Lift (Bridge)",
        "helps_with": "knees moving inward",
        "sets": "3 sets of 12",
        "steps": [
            "Lie flat on your back with your knees bent and feet flat on the floor, hip-width apart.",
            "Push down through your heels and lift your hips until your body is a straight line from shoulders to knees.",
            "Hold at the top for 2 seconds while squeezing your buttock muscles, then lower slowly.",
        ],
        "safety": "Keep your lower back relaxed; stop if you feel pinching in your hips or back.",
    },
    "wall-sit": {
        "name": "Wall Sit",
        "helps_with": "stronger thighs and steadier knees",
        "sets": "3 holds of 30 seconds",
        "steps": [
            "Stand with your back flat against a smooth wall. Walk your feet out until your heels are about two of your own foot-lengths from the wall, hip-width apart.",
            "Slowly slide your back down the wall. Stop when your thighs are level with the floor or higher, and never go lower than that.",
            "Keep your knees above your ankles and pointing over your toes, not falling inward. Hold, then slide back up to stand.",
        ],
        "safety": "Never sit lower than thighs level with the floor. If your knees hurt, slide up higher or stop.",
    },
    "single-leg-balance": {
        "name": "Single-Leg Balance",
        "helps_with": "side-to-side hip and ankle balance",
        "sets": "3 holds of 30 seconds per leg",
        "steps": [
            "Stand tall next to a wall or sturdy chair you can hold, and lift one foot slightly off the floor.",
            "Keep a small bend in your standing knee and keep your hips level without tipping to one side.",
            "Hold steady while looking straight ahead, then switch legs.",
        ],
        "safety": "Keep a wall or chair within reach so you can steady yourself if you wobble.",
    },
    "slow-squat": {
        "name": "Slow Tempo Squat",
        "helps_with": "keeping knees in line when you bend",
        "sets": "3 sets of 8",
        "steps": [
            "Stand with your feet shoulder-width apart and toes turned out a little.",
            "Push your hips back and bend your knees slowly over 3 full seconds, keeping your kneecaps pointing over your middle toes.",
            "Pause for 1 second at the bottom, then stand back up smoothly.",
        ],
        "safety": "Only go as low as feels comfortable. Stop if your knees hurt.",
    },
    "soft-landing-practice": {
        "name": "Soft Landing Practice",
        "helps_with": "landing softly from jumps",
        "sets": "3 sets of 6 small hops",
        "steps": [
            "Stand with your feet hip-width apart and your knees slightly bent, next to a wall or chair you can grab.",
            "Start slow: rise up onto your toes and lower your heels 5 times without leaving the floor, to get the feel.",
            "Now do one small hop, just a few centimeters off the floor. Land quietly on the front of your feet, then let your heels come down and your knees bend.",
            "Hold the landing for 2 seconds with your knees pointing over your toes, not falling inward. Rest, then do the next hop.",
        ],
        "safety": "Keep the hops small and land quietly. Skip this one if your knees or ankles hurt or you feel unsteady.",
    },
    "side-lying-leg-raise": {
        "name": "Side-Lying Leg Raise",
        "helps_with": "outer hip strength to stop knees falling inward",
        "sets": "3 sets of 12 per side",
        "steps": [
            "Lie on your side with your bottom leg slightly bent for balance and your top leg straight in line with your body.",
            "Keep your toes pointing forward and slowly lift your top leg about 30 centimeters toward the ceiling.",
            "Lower your leg back down slowly over 2 seconds without rolling your hips backward.",
        ],
        "safety": "Move slowly and lift only as high as is comfortable. Stop if your hip hurts.",
    },
    "step-down": {
        "name": "Controlled Step-Down",
        "helps_with": "knee control on one leg, like on stairs",
        "sets": "3 sets of 8 per leg",
        "steps": [
            "Stand on the bottom stair facing down the stairs, holding the railing with one hand.",
            "Keep your right foot on the step. Move your left foot forward off the edge so it hangs in the air.",
            "Slowly bend your right knee to lower your left heel until it lightly touches the floor, without putting weight on it.",
            "Straighten your right knee to come back up. Keep your right knee pointing straight ahead the whole time, not wobbling inward.",
            "After all your reps, switch: keep your left foot on the step and lower your right heel.",
        ],
        "safety": "Use only the bottom stair and hold the railing the whole time. Never stand on a book, box or anything that can slide. Stop if your knee hurts.",
    },
    "calf-raise": {
        "name": "Double-Leg Calf Raise",
        "helps_with": "steady ankles and a strong push-off",
        "sets": "3 sets of 15",
        "steps": [
            "Stand tall with your feet hip-width apart and your fingertips lightly touching a wall or chair for balance.",
            "Press through the front of both feet to lift your heels as high off the ground as is comfortable.",
            "Pause for 1 second at the top, then lower your heels slowly back to the floor.",
        ],
        "safety": "Keep a hand on the wall or chair for balance. Stop if your ankles or calves hurt.",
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
