import dotenv from "dotenv";
import { fal } from "@fal-ai/client";
import fs from "fs";
import axios from "axios";

dotenv.config();

fal.config({
    credentials: process.env.FAL_KEY,
});

async function generateImage() {
    try {
        const result = await fal.subscribe(
            "fal-ai/fast-sdxl",
            {
                input: {
                    prompt:
                        "Educational diagram of Wumpus World with labeled 4x4 grid, textbook style, AI agent, pits, gold, clean educational infographic",
                },
            }
        );

        const imageUrl = result.data.images[0].url;

        console.log("Generated Image URL:");
        console.log(imageUrl);

        const imageResponse = await axios({
            url: imageUrl,
            method: "GET",
            responseType: "arraybuffer",
        });

        fs.writeFileSync(
            "wumpus.png",
            imageResponse.data
        );

        console.log("Image saved successfully!");
    } catch (error) {
        console.error("FAL Error:", error);
    }
}

generateImage();