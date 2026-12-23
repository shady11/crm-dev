import {useState} from "react";
import {useLocation, useNavigationType} from "react-router-dom";

/**
 * A key for a list page that reads its filters from the URL once, on mount.
 * It changes each time a link carrying one of those filters is followed, so
 * the link also works from the page it leads to (the header's island is on
 * every page). The page's own changes replace the URL and leave it alone.
 */
export function useFilterLinkKey(params: string[]) {
    const {key, search} = useLocation();
    const navigationType = useNavigationType();
    const [linkKey, setLinkKey] = useState(key);

    if (key !== linkKey && navigationType === "PUSH") {
        const searchParams = new URLSearchParams(search);
        if (params.some((param) => searchParams.has(param))) setLinkKey(key);
    }
    return linkKey;
}
