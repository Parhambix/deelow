"use strict";

document.addEventListener("DOMContentLoaded", () => {

    const navBtn = document.getElementById("navProfileBtn");
    const sheet  = ProfileSheet.getSheet();

    if (!navBtn || !sheet) return;

    let cachedProfile = null;

    navBtn.addEventListener("click", () => {
        sheet.onClose = null;

        sheet.openWithFetch(async () => {
            if (!cachedProfile) {
                const res  = await fetch(`/api/profile/${window.CURRENT_USER_ID}`);
                const data = await res.json();
                if (!data.success) throw new Error("profile fetch failed");
                cachedProfile = data.user;
            }
            return ProfileSheet.renderProfile(cachedProfile, { showActions: false });
        });
    });

});
