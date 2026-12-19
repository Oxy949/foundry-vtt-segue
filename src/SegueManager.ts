import { MODULE_ID, MODULE_NAME } from "./constants";
import { SegueParameters } from "./interfaces";

/**
 * Manages the full scene segue animation, including fade out/in, displaying text, etc.
 */
export class SegueManager {

    /**
     * Executes a full segue animation to transition to a new scene.
     * 
     * @param scene The target Scene document 
     * @param options Configuration options
     * @param options.displayText The text to display
     * @param options.fadeOutDuration The duration of the fade out from the current scene (ms)
     * @param options.textDisplayDuration The duration the text is displayed (ms)
     * @param options.fadeInDuration The duration of the fade in to the new scene (ms)
     * @param options.textSize The font size
     * @param options.textColor The color of the text
     * @param options.fontFamily The font family
     * @param options.textFadeInDuration Duration of text fade in (ms)
     * @param options.textFadeOutDuration Duration of text fade out (ms)
     * @param mode Use "view" for a local pull or "activate" for a world-wide transition.
     * 
     * @see ConfigurationManager
     * @see interfaces
     */
    static async executeFullSegue(scene: Scene, options: SegueParameters, mode: "activate" | "view" = "activate") {
        console.log(`%c🎬 ${MODULE_NAME} | Initiating Segue to ${scene.name}`, "color: orange; font-weight: bold;");
        // console.log(`${MODULE_NAME} | segue Options:`, options);

        // prevent segue if the scene is already active
        // !! MOVED !! to socketlib registration in init hook so all clients (including the gm) don't execute the segue on an active scene
        // if (canvas.scene?.id === scene.id) {
        //     if (game.user?.isGM) {
        //         ui.notifications.warn(`${MODULE_NAME} | Target scene "${scene.name}" is already active. Segue NOT proceeding...`);
        //     }
        //     return;
        // }

        const {
            displayText,
            fadeOutDuration,
            textDisplayDuration,
            fadeInDuration,
            textSize,
            textColor,
            fontFamily,
            textFadeInDuration,
            textFadeOutDuration
        } = options;

        // create overlay for transition
        const overlay = $('<div class="segue-overlay"></div>');
        const textElement = $(`<div class="segue-text">${displayText}</div>`);

        // TODO: clean this up... the logic/wording is slightly confusing
        // check gm setting for over/under Foundry UI elements. Default Foundry UI has z-index=30, Foundry UI notifications have z-index=99999
        const overUI = game.settings.get(MODULE_ID, 'segueOverUI');
        const gmUnderUI = game.settings.get(MODULE_ID, 'gmSegueUnderUI');

        let overlayZIndex: number;

        // if (overUI) {
        //     // Global setting: always display overlay above UI
        //     overlayZIndex = 99999;
        // } else {
        //     if (game.user?.isGM) {
        //         // GM-specific override: display under UI if gmUnderUI is true
        //         overlayZIndex = gmUnderUI ? 29 : 99999;
        //     } else {
        //         // Players: always display overlay above UI
        //         overlayZIndex = 99999;
        //     }
        // }

        if (overUI) {
            overlayZIndex = 99999;
        } else {
            overlayZIndex = 29;
        }

        if (game.user?.isGM) {
            if (gmUnderUI) {
                overlayZIndex = 29;
            } else {
                overlayZIndex = 99999;
            }
        }

        // const overlayZIndex = overUI ? 99999 : 29;

        overlay.css({
            position: 'fixed',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            backgroundColor: 'black',
            opacity: 0,
            zIndex: overlayZIndex
        });

        // wait for css loading of font family/size
        try {
            await document.fonts.load(`${textSize}px "${fontFamily}"`);
        } catch (error) {
            console.warn(`${MODULE_NAME} | Could not load ${fontFamily}, using a fallback font.`, error);
        }

        textElement.css({
            position: 'absolute',
            top: '50%',
            left: '50%',
            width: '80%',
            whiteSpace: 'pre-line',
            transform: 'translate(-50%, -50%)',
            color: textColor,
            fontSize: `${textSize}px`,
            textAlign: 'center',
            textShadow: '2px 2px 4px rgba(0,0,0,0.7)',
            opacity: 0,
            fontFamily: fontFamily
        });

        // add text to overlay and append
        overlay.append(textElement);
        $('body').append(overlay);

        // delay helper
        const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

        // execute the configured Segue
        try {
            // console.log(`${MODULE_NAME} | fading out current scene (${fadeOutDuration}ms)...`);
            await overlay.animate({ opacity: 1 }, fadeOutDuration, 'linear').promise();

            // A targeted pull owns its local canvas draw. Only global segues
            // wait for the GM to activate the scene for the entire world.
            const canvasReadyPromise = mode === "view"
                ? scene.view()
                : this.activateScene(scene, options);

            // immediately start/fade-in text display while new canvas is loading behind overlay
            const textDisplayPromise = (async () => {
                if (displayText) {
                    await textElement.animate({ opacity: 1 }, textFadeInDuration, 'linear').promise();
                    await delay(Math.max(0, textDisplayDuration - 1000));
                    await textElement.animate({ opacity: 0 }, textFadeOutDuration, 'linear').promise();
                } else {
                    // no text provided, give a slight delay to avoid jank
                    await delay(500);
                }
            })();

            // wait for canvas loading and text display to complete
            await Promise.all([canvasReadyPromise, textDisplayPromise]);

            // fade into new scene
            await overlay.animate({ opacity: 0 }, fadeInDuration, 'linear').promise();

        } catch (error: any) {
            console.error(`${MODULE_NAME} | Error during segue:`, error);

            // notify GM on failure
            ui.notifications.error(game.i18n.localize(`SEGUE.Notifications.SegueFailed`) + ": " + (error as Error).message);

        } finally {
            // clean up
            overlay.remove();
            console.log(`%c🎬 ${MODULE_NAME} | Segue to ${scene.name} complete!`, "color: orange; font-weight: bold;");
        }
    }

    private static async activateScene(scene: Scene, options: SegueParameters): Promise<void> {
        const { fadeOutDuration, textDisplayDuration, fadeInDuration } = options;
        const timeout = Math.max(5000, fadeOutDuration + textDisplayDuration + fadeInDuration + 2000);
        const ready = new Promise<void>(resolve => {
            const hookId = Hooks.once("canvasReady", () => {
                clearTimeout(timer);
                resolve();
            });
            const timer = setTimeout(() => {
                Hooks.off("canvasReady", hookId);
                resolve();
            }, timeout);
        });

        if (game.user?.isGM) await scene.activate();
        await ready;
    }
}
