import axios from "axios";
import fs from "fs";
import dotenv from "dotenv";

dotenv.config();

async function generateImage() {
    try {
        const response = await axios({
            url: "https://router.huggingface.co/hf-inference/models/stabilityai/stable-diffusion-xl-base-1.0",
            headers: {
                Authorization: `Bearer ${process.env.HUGGINGFACE_API_KEY}`,
                Accept: "image/png",
                "Content-Type": "application/json",
            },
            data: {
                inputs:
                    "Educational diagram of Wumpus World with labeled 4x4 grid, textbook style",
            },
            responseType: "arraybuffer",
        });

        fs.writeFileSync("wumpus.png", response.data);

        console.log("Image generated successfully!");
    } catch (error) {
        console.error(
            "SDXL Error:",
            error.response?.status,
            error.response?.statusText
        );

        console.log(
            error.response?.data?.toString()
        );
    }
}

generateImage();