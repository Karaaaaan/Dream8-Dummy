let slideIndex = 0;
let slideTimer;

function toggleMenu() {
    const nav = document.getElementById("navigation");
    if (nav) {
        nav.classList.toggle("open");
    }
}

function showSlide(index) {
    const slides = document.querySelectorAll(".slide");
    const dots = document.querySelectorAll(".dot");

    if (slides.length === 0) return;

    slideIndex = (index + slides.length) % slides.length;

    slides.forEach(slide => slide.classList.remove("active"));
    dots.forEach(dot => dot.classList.remove("active"));

    slides[slideIndex].classList.add("active");

    if (dots[slideIndex]) {
        dots[slideIndex].classList.add("active");
    }
}

function changeSlide(direction) {
    showSlide(slideIndex + direction);
    resetTimer();
}

function currentSlide(index) {
    showSlide(index);
    resetTimer();
}

function startTimer() {
    const slides = document.querySelectorAll(".slide");
    if (slides.length === 0) return;

    slideTimer = setInterval(() => {
        showSlide(slideIndex + 1);
    }, 4000);
}

function resetTimer() {
    clearInterval(slideTimer);
    startTimer();
}

function setupEnquiryForm() {
    const form = document.getElementById("enquiryForm");
    const formMessage = document.getElementById("formMessage");

    if (!form) return;

    form.addEventListener("submit", async function (event) {
        event.preventDefault();

        const submitBtn = form.querySelector(".submit-btn");
        const formData = new FormData(form);
        const payload = {
            name: String(formData.get("name") || "").trim(),
            email: String(formData.get("email") || "").trim(),
            phone: String(formData.get("phone") || "").trim(),
            subject: String(formData.get("subject") || "").trim(),
            message: String(formData.get("message") || "").trim()
        };

        formMessage.textContent = "";
        formMessage.className = "";
        submitBtn.disabled = true;
        submitBtn.textContent = "Submitting...";

        const isNodeServer =
            (window.location.protocol === "http:" || window.location.protocol === "https:") &&
            window.location.port === "3000";
        const apiUrl = isNodeServer ? "/api/enquiry" : "http://localhost:3000/api/enquiry";

        try {
            const response = await fetch(apiUrl, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(payload)
            });

            const rawText = await response.text();
            let result = {};
            try {
                result = rawText ? JSON.parse(rawText) : {};
            } catch {
                result = {};
            }

            if (!response.ok || !result.success) {
                throw new Error(
                    result.message ||
                    `Server error (${response.status}). Make sure 'node node.js' is running on http://localhost:3000.`
                );
            }

            formMessage.textContent = result.message;
            formMessage.className = "success";
            form.reset();
        } catch (error) {
            const msg = error && error.name === "TypeError"
                ? "Could not connect to the backend. Start it with 'node node.js' and try again."
                : (error.message || "Something went wrong. Please try again.");
            formMessage.textContent = msg;
            formMessage.className = "error";
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = "Submit Enquiry";
        }
    });
}

document.addEventListener("DOMContentLoaded", function () {
    showSlide(0);
    startTimer();
    setupEnquiryForm();
});
